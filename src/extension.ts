import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { detectContextWindow, checkConnection, checkAnthropicConnection, resolveModelId } from './services/api-client';
import { HistoryEntry } from './services/history-service';
import { HistoryManagerService } from './services/HistoryManagerService';
import { collectWorkspaceContext, collectDiagnostics, getDefaultCwd } from './workspace/context';
import { detectCliHelpers } from './services/cli-helper';
import { runAgentLoop, ConfirmWriteRequest, ConfirmCommandRequest, ConfirmCommandDecision, TodoItem, HybridActivityEvent, UserInput } from './agent/loop';
import { SYSTEM_PROMPT } from './agent/prompt';
import { loadSettings, saveSettings, buildApiEndpoint, buildAuthHeader, EucodeSettings, RagProvider } from './config/settings';
import { EucodeInlineCompletionProvider } from './providers/inline-completion-provider';
import { EucodeFixCodeActionProvider, executeFixWithEucode } from './providers/fix-code-action-provider';
import { loadCommands, appendCommand, getCommandsFilePath, watchCommandsFile, CustomCommand, CommandsScope } from './services/custom-commands';
import { deleteSessionMemory, getSessionMemoryPath, rememberDecision } from './services/memory-service';
import { ensureEucodeWorkspace, revealEucodeDir, getEucodePath, EUCODE_MCP_FILENAME } from './services/workspace-init';
import { McpManager, McpScope, McpServerEntry } from './services/mcp-manager';
import { McpPanel } from './services/mcp-panel';
import { SkillsPanel } from './services/skills-panel';
import { indexWorkspaceForRag, indexSingleFileForRag, removeFileFromRag } from './services/rag-indexer';
import { VoiceServer, generatePairingToken } from './services/voice-server';
import { AudioCapture } from './services/audio-capture';
import { WakeWordListener, WakeWordState } from './services/wake-word';
import { DEFAULT_MODEL, JARVIS_ENABLED, clampContextBudget, defaultContextBudgetForProvider } from './utils/constants';

class EucodeViewProvider implements vscode.WebviewViewProvider {
    public static readonly viewType = 'eucode-ia.chatView';
    private _historyManager: HistoryManagerService;
    private _sessionHistory: HistoryEntry[] = [];
    private _settings: EucodeSettings;

    public getCurrentSettings(): EucodeSettings { return this._settings; }
    private _pendingConfirms = new Map<string, (approved: boolean) => void>();
    private _pendingCommandConfirms = new Map<string, (decision: ConfirmCommandDecision) => void>();
    private _abortController: AbortController | null = null;
    private _injectMessage: ((msg: UserInput) => void) | null = null;
    // Mensagens enviadas enquanto a tarefa ainda esta sendo preparada.
    private _earlyMessages: UserInput[] = [];
    private _busy = false;
    private _autoMode = false;
    private _windowFocused: boolean = true;
    private _voiceServer: VoiceServer | null = null;
    private _injectFromVoice: ((text: string, source: 'mobile' | 'webview') => void) | null = null;
    private _audioCapture: AudioCapture | null = null;
    private _wakeWord: WakeWordListener | null = null;

    constructor(private readonly _context: vscode.ExtensionContext, private readonly _mcp: McpManager, private readonly _mcpPanel: McpPanel) {
        this._historyManager = new HistoryManagerService(_context);
        this._sessionHistory = this._historyManager.load();
        this._settings = loadSettings(_context);
    }

    private _webview: vscode.Webview | null = null;
    private _showMcpWhenReady = false;
    private readonly _skills = new SkillsPanel();

    public notifyMcpChanged(): void { this._webview?.postMessage(this._mcpPanel.state()); }

    // Abre a tela de servidores MCP. Se o chat ainda nao carregou, espera o
    // webview_ready: antes disso a mensagem se perderia.
    public async showMcp(): Promise<void> {
        if (!this._webview) { this._showMcpWhenReady = true; }
        await vscode.commands.executeCommand('eucode-ia.chatView.focus');
        this._webview?.postMessage({ command: 'mcp_show' });
    }

    resolveWebviewView(
        webviewView: vscode.WebviewView,
        _ctx: vscode.WebviewViewResolveContext,
        _token: vscode.CancellationToken
    ) {
        webviewView.webview.options = {
            enableScripts: true,
            localResourceRoots: [this._context.extensionUri],
        };

        const htmlPath = path.join(this._context.extensionUri.fsPath, 'webviews', 'chatPanel.html');
        webviewView.webview.html = fs.readFileSync(htmlPath, 'utf8');

        const notify = (text: string) => webviewView.webview.postMessage({ command: 'status', text });

        this._windowFocused = vscode.window.state.focused;
        this._context.subscriptions.push(
            vscode.window.onDidChangeWindowState(state => { this._windowFocused = state.focused; })
        );

        const notifyUser = (message: string, actions: string[] = []) => {
            if (!this._windowFocused) {
                vscode.window.showInformationMessage(`Eucode IA: ${message}`, ...actions).then(action => {
                    if (action) { webviewView.show(true); }
                });
                // Notificacao nativa do sistema operacional (macOS)
                if (process.platform === 'darwin') {
                    const safe = message.replace(/"/g, '\\"');
                    require('child_process').exec(
                        `osascript -e 'display notification "${safe}" with title "Eucode IA"'`
                    );
                }
            }
        };

        // Quando a wake word esta ativa, tenta resolver a aprovacao por voz em
        // paralelo ao card visual. `onYes`/`onNo` so disparam se o pending ainda
        // existir (ou seja, o usuario nao clicou antes). Mantem mãos-livres.
        const tryVoiceApproval = (
            pendingId: string,
            stillPending: () => boolean,
            onYes: () => void,
            onNo: () => void,
        ) => {
            if (!this._wakeWord?.isRunning()) { return; }
            // Espera a pergunta falada ("Posso editar X? Diga sim ou não")
            // terminar antes de abrir o microfone, senao captura a propria voz.
            const APPROVAL_SPEAK_DELAY_MS = 2800;
            setTimeout(() => {
                if (!stillPending() || !this._wakeWord?.isRunning()) { return; }
                webviewView.webview.postMessage({ command: 'voice_approval_listening', id: pendingId });
                this._wakeWord.captureYesNo().then(verdict => {
                if (!stillPending()) { return; } // usuario ja decidiu no clique
                if (verdict === 'yes') {
                    webviewView.webview.postMessage({ command: 'voice_approval_result', id: pendingId, verdict: 'yes' });
                    onYes();
                } else if (verdict === 'no') {
                    webviewView.webview.postMessage({ command: 'voice_approval_result', id: pendingId, verdict: 'no' });
                    onNo();
                } else {
                    // 'unclear' apos as tentativas — deixa o card para clique manual.
                    webviewView.webview.postMessage({ command: 'voice_approval_result', id: pendingId, verdict: 'unclear' });
                }
                }).catch(() => { /* falha de captura — card permanece para clique */ });
            }, APPROVAL_SPEAK_DELAY_MS);
        };

        const makeConfirmWrite = (): (req: ConfirmWriteRequest) => Promise<boolean> =>
            (req) => new Promise<boolean>((resolve) => {
                const id = `confirm_${Date.now()}`;
                this._pendingConfirms.set(id, resolve);
                webviewView.webview.postMessage({ command: 'confirm_write', id, filePath: req.filePath, before: req.before, after: req.after });
                notifyUser(`Aguardando aprovacao para editar "${path.basename(req.filePath)}"`, ['Abrir chat']);
                tryVoiceApproval(
                    id,
                    () => this._pendingConfirms.has(id),
                    () => { this._pendingConfirms.delete(id); resolve(true); },
                    () => { this._pendingConfirms.delete(id); resolve(false); },
                );
            });

        const makeConfirmCommand = (): (req: ConfirmCommandRequest) => Promise<ConfirmCommandDecision> =>
            (req) => new Promise<ConfirmCommandDecision>((resolve) => {
                const id = `cmd_${Date.now()}`;
                this._pendingCommandConfirms.set(id, resolve);
                webviewView.webview.postMessage({ command: 'confirm_command', id, cmd: req.command, cwd: req.cwd, mcpServer: req.mcpServer, access: req.access, helper: req.helper });
                notifyUser(req.helper ? `Aguardando aprovacao para usar o ${req.helper}` : req.access ? `Aguardando aprovacao para acessar "${req.access.path}"` : req.mcpServer ? `Aguardando aprovacao para usar o servidor MCP "${req.mcpServer}"` : `Aguardando aprovacao para executar comando`, ['Abrir chat']);
                tryVoiceApproval(
                    id,
                    () => this._pendingCommandConfirms.has(id),
                    // "sim" por voz aprova so esta vez (mais seguro que 'session').
                    () => { this._pendingCommandConfirms.delete(id); resolve('once'); },
                    () => { this._pendingCommandConfirms.delete(id); resolve('block'); },
                );
            });

        const getDiagnostics = (): string => collectDiagnostics();

        const makeTodoUpdate = () => (todos: TodoItem[], intro?: string) => {
            webviewView.webview.postMessage({ command: 'todo_update', todos, intro });
        };

        const pingAndNotify = async (s: EucodeSettings) => {
            const online = s.provider === 'anthropic'
                ? await checkAnthropicConnection(s.apiKey)
                : await checkConnection(buildApiEndpoint(s), buildAuthHeader(s));
            webviewView.webview.postMessage({ command: 'connection_status', online });
        };

        this._context.subscriptions.push(
            vscode.workspace.onDidChangeWorkspaceFolders(() => {
                this._sessionHistory = this._historyManager.load();
                const filtered = this._sessionHistory.filter(e => !e.content.startsWith('ERRO DE CONEXAO'));
                webviewView.webview.postMessage({ command: 'load_history', entries: filtered });
            })
        );

        const sendOpenFiles = () => {
            const ctx = collectWorkspaceContext();
            webviewView.webview.postMessage({ command: 'open_files', files: ctx.openFiles });
        };

        // Loads commands from the configured scope and pushes them to the
        // webview so the chat input can autocomplete on `/`. Errors come
        // through as a separate field for non-blocking display.
        const pushCommandsToWebview = () => {
            const scope = this._settings.customCommandsScope;
            const { commands, errors } = loadCommands(scope);
            webviewView.webview.postMessage({
                command: 'command_list',
                commands,
                errors,
                scope,
                filePath: getCommandsFilePath(scope),
            });
        };

        // Hot-reload: rewatch whenever the scope changes
        let commandsWatcher: vscode.Disposable = watchCommandsFile(
            this._settings.customCommandsScope,
            () => pushCommandsToWebview()
        );
        this._context.subscriptions.push({
            dispose: () => commandsWatcher.dispose(),
        });

        const rewatchCommands = () => {
            commandsWatcher.dispose();
            commandsWatcher = watchCommandsFile(
                this._settings.customCommandsScope,
                () => pushCommandsToWebview()
            );
        };

        // Voice server: ensures a pairing token exists, then (re)starts the
        // HTTP server when the user enables voice features in settings.
        const ensurePairingToken = async (): Promise<string> => {
            if (this._settings.voicePairingToken) { return this._settings.voicePairingToken; }
            const token = generatePairingToken();
            this._settings = { ...this._settings, voicePairingToken: token };
            await saveSettings(this._context, this._settings);
            return token;
        };

        const dispatchVoiceText = (text: string, source: 'mobile' | 'webview') => {
            // Reuse the inject path if the agent is currently running; otherwise
            // post a synthetic user_input message to the webview so the regular
            // flow takes over (renders the bubble, hits the LLM, etc).
            if (this._injectMessage) {
                this._injectMessage({ text });
            } else {
                webviewView.webview.postMessage({ command: 'voice_text_received', text, source });
            }
        };
        this._injectFromVoice = dispatchVoiceText;

        const startOrUpdateVoiceServer = async () => {
            // JARVIS pausado: nunca sobe o servidor HTTP de voz (remove a
            // superfície de rede do caminho padrão). Se já estava rodando de
            // uma sessão anterior, garante que pare.
            if (!JARVIS_ENABLED) {
                if (this._voiceServer?.isRunning()) { await this._voiceServer.stop(); }
                return;
            }
            if (!this._settings.voiceServerEnabled) {
                if (this._voiceServer?.isRunning()) { await this._voiceServer.stop(); }
                return;
            }
            const token = await ensurePairingToken();
            const cfg = {
                port: this._settings.voiceServerPort || 9876,
                bindAll: this._settings.voiceServerExposeNetwork,
                token,
                whisperEndpoint: this._settings.whisperEndpoint,
                whisperModel: this._settings.whisperModel,
                onVoiceInput: dispatchVoiceText,
                onLog: (msg: string) => console.log(msg),
            };
            if (this._voiceServer?.isRunning()) {
                await this._voiceServer.stop();
            }
            this._voiceServer = new VoiceServer(cfg);
            try {
                const info = await this._voiceServer.start();
                webviewView.webview.postMessage({
                    command: 'voice_server_status',
                    running: true,
                    host: info.host,
                    port: info.port,
                });
            } catch (e) {
                webviewView.webview.postMessage({
                    command: 'voice_server_status',
                    running: false,
                    error: e instanceof Error ? e.message : String(e),
                });
            }
        };
        this._context.subscriptions.push({
            dispose: () => { this._voiceServer?.stop(); },
        });
        startOrUpdateVoiceServer();

        // ── Wake word (escuta continua "Eucode" → grava ate pausa → envia) ──
        const wwLog = (m: string) => {
            console.log(m);
            webviewView.webview.postMessage({ command: 'jarvis_log', text: m });
        };
        const startOrUpdateWakeWord = async () => {
            // JARVIS pausado: nunca inicia a escuta contínua por wake word.
            if (!JARVIS_ENABLED) {
                if (this._wakeWord?.isRunning()) { this._wakeWord.stop(); }
                webviewView.webview.postMessage({ command: 'wake_word_state', state: 'idle' });
                return;
            }
            const wantOn = this._settings.jarvisEnabled && this._settings.wakeWordEnabled;
            if (!wantOn) {
                if (this._wakeWord?.isRunning()) { this._wakeWord.stop(); }
                webviewView.webview.postMessage({ command: 'wake_word_state', state: 'idle' });
                return;
            }
            const bin = await AudioCapture.checkFfmpeg();
            if (!bin) {
                webviewView.webview.postMessage({
                    command: 'wake_word_state', state: 'idle',
                    error: 'ffmpeg nao encontrado (brew install ffmpeg)',
                });
                return;
            }
            const cfg = {
                ffmpegPath: bin,
                deviceIndex: this._settings.micDeviceIndex,
                wakeWord: (this._settings.wakeWord || 'eucode').toLowerCase(),
                silenceSeconds: 5,
                maxCommandSeconds: 30,
                listenWindowSeconds: 3,
                transcribe: (wav: Buffer) => transcribeViaWhisper(
                    this._settings.whisperEndpoint,
                    this._settings.whisperModel,
                    this._settings.whisperLanguage,
                    wav,
                    'audio/wav'
                ),
                onCommand: (text: string) => dispatchVoiceText(text, 'webview'),
                onState: (state: WakeWordState) =>
                    webviewView.webview.postMessage({ command: 'wake_word_state', state }),
                log: wwLog,
            };
            if (this._wakeWord?.isRunning()) {
                this._wakeWord.updateConfig(cfg);
            } else {
                this._wakeWord = new WakeWordListener(cfg);
                this._wakeWord.start();
            }
        };
        this._context.subscriptions.push({ dispose: () => { this._wakeWord?.stop(); } });
        startOrUpdateWakeWord();

        this._context.subscriptions.push(
            vscode.window.onDidChangeActiveTextEditor(() => sendOpenFiles()),
            vscode.window.tabGroups.onDidChangeTabs(() => sendOpenFiles())
        );

        webviewView.webview.onDidReceiveMessage(async (message: any) => {
            if (message?.command === 'jarvis_log') {
                console.log('[JARVIS]', message.text);
                return;
            }

            if (typeof message?.command === 'string' && message.command.startsWith('skills_')) {
                await this._skills.handle(message, (m) => { webviewView.webview.postMessage(m); });
                return;
            }
            if (typeof message?.command === 'string' && message.command.startsWith('mcp_')) {
                await this._mcpPanel.handle(message, (m) => { webviewView.webview.postMessage(m); });
                return;
            }

            if (message?.command === 'webview_ready') {
                webviewView.webview.postMessage({ command: 'auto_state', on: this._context.workspaceState.get<boolean>(AUTO_KEY, false) });
                this._webview = webviewView.webview;
                webviewView.webview.postMessage(this._skills.state());
                if (this._showMcpWhenReady) {
                    this._showMcpWhenReady = false;
                    webviewView.webview.postMessage({ command: 'mcp_show' });
                }
                // Initialize/migrate the .eucode/ workspace folder. Idempotent —
                // safe to call on every open. Surfaces a notification if legacy
                // files were moved into .eucode/ this run.
                const initResult = ensureEucodeWorkspace();
                // Conecta em segundo plano, para o primeiro pedido ja achar tudo pronto.
                this._mcp.refresh().catch(() => { /* status no comando de MCP */ });
                if (initResult.migrated.length > 0) {
                    const moved = initResult.migrated.join(', ');
                    vscode.window.showInformationMessage(
                        `Eucode IA: ${moved} foram movidos para .eucode/. Tudo continua funcionando.`,
                        'Abrir pasta'
                    ).then(action => { if (action === 'Abrir pasta') { revealEucodeDir(); } });
                }

                webviewView.webview.postMessage({
                    command: 'load_config',
                    jarvisFeatureEnabled: JARVIS_ENABLED,
                    provider: this._settings.provider,
                    apiHost: this._settings.apiHost,
                    apiKey: this._settings.apiKey,
                    model: this._settings.model,
                    enabledTools: this._settings.enabledTools,
                    ragEnabled: this._settings.ragEnabled,
                    ragProvider: this._settings.ragProvider,
                    ragEndpoint: this._settings.ragEndpoint,
                    ragCollection: this._settings.ragCollection,
                    ragEmbedHost: this._settings.ragEmbedHost,
                    ragEmbedModel: this._settings.ragEmbedModel,
                    cliHelperMode: this._settings.cliHelperMode,
                    cliHelperName: this._settings.cliHelperName,
                    cliDetected: (await detectCliHelpers()).map(h => h.label),
                    signCommits: this._settings.signCommits,
                    verifyBeforeDone: this._settings.verifyBeforeDone,
                    signCommitsSkip: this._settings.signCommitsSkip,
                    hybridEnabled: this._settings.hybridEnabled,
                    supportProvider: this._settings.supportProvider,
                    supportApiKey: this._settings.supportApiKey,
                    supportModel: this._settings.supportModel,
                    inlineCompletionEnabled: this._settings.inlineCompletionEnabled,
                    fixWithEucodeEnabled: this._settings.fixWithEucodeEnabled,
                    customCommandsScope: this._settings.customCommandsScope,
                    hybridIntensity: this._settings.hybridIntensity,
                    projectIntelEnabled: this._settings.projectIntelEnabled,
                    contextTokenBudget: this._settings.contextTokenBudget,
                    providerContextDefaults: {
                        lmstudio: defaultContextBudgetForProvider('lmstudio'),
                        mlx: defaultContextBudgetForProvider('mlx'),
                        ollama: defaultContextBudgetForProvider('ollama'),
                        anthropic: defaultContextBudgetForProvider('anthropic'),
                    },
                    jarvisEnabled: this._settings.jarvisEnabled,
                    jarvisAutoSpeak: this._settings.jarvisAutoSpeak,
                    jarvisTtsVoice: this._settings.jarvisTtsVoice,
                    jarvisTtsRate: this._settings.jarvisTtsRate,
                    whisperEndpoint: this._settings.whisperEndpoint,
                    whisperModel: this._settings.whisperModel,
                    whisperLanguage: this._settings.whisperLanguage,
                    voiceServerEnabled: this._settings.voiceServerEnabled,
                    voiceServerPort: this._settings.voiceServerPort,
                    voiceServerExposeNetwork: this._settings.voiceServerExposeNetwork,
                    micDeviceIndex: this._settings.micDeviceIndex,
                    wakeWordEnabled: this._settings.wakeWordEnabled,
                    wakeWord: this._settings.wakeWord,
                });
                const history = this._sessionHistory.filter(e => !e.content.startsWith('ERRO DE CONEXAO'));
                webviewView.webview.postMessage({ command: 'load_history', entries: history });
                webviewView.webview.postMessage({ command: 'load_sessions', sessions: this._historyManager.loadSessions() });
                pingAndNotify(this._settings);
                sendOpenFiles();
                pushCommandsToWebview();
                return;
            }

            if (message?.command === 'new_session') {
                this._sessionHistory = await this._historyManager.newSession();
                webviewView.webview.postMessage({ command: 'session_started', entries: [] });
                webviewView.webview.postMessage({ command: 'load_sessions', sessions: this._historyManager.loadSessions() });
                return;
            }

            if (message?.command === 'load_session') {
                this._sessionHistory = await this._historyManager.loadSession(message.id);
                webviewView.webview.postMessage({ command: 'load_history', entries: this._sessionHistory });
                webviewView.webview.postMessage({ command: 'load_sessions', sessions: this._historyManager.loadSessions() });
                return;
            }

            if (message?.command === 'delete_session') {
                // Delete the per-session memory file alongside the session itself
                deleteSessionMemory(message.id);
                await this._historyManager.deleteSession(message.id);
                this._sessionHistory = this._historyManager.load();
                webviewView.webview.postMessage({ command: 'load_sessions', sessions: this._historyManager.loadSessions() });
                return;
            }

            if (message?.command === 'save_config') {
                this._settings = {
                    provider: message.provider ?? this._settings.provider,
                    apiHost: message.apiHost ?? this._settings.apiHost,
                    // Empty string from UI means "don't change" — preserve stored key.
                    // (UI sends '' when the user doesn't retype the key on save.)
                    apiKey: (message.apiKey && message.apiKey.length > 0)
                        ? message.apiKey
                        : this._settings.apiKey,
                    model: message.model ?? '',
                    enabledTools: message.enabledTools ?? this._settings.enabledTools,
                    ragEnabled: message.ragEnabled ?? this._settings.ragEnabled,
                    ragProvider: message.ragProvider ?? this._settings.ragProvider,
                    ragEndpoint: message.ragEndpoint ?? this._settings.ragEndpoint,
                    ragCollection: message.ragCollection ?? this._settings.ragCollection,
                    ragEmbedHost: message.ragEmbedHost ?? this._settings.ragEmbedHost,
                    ragEmbedModel: message.ragEmbedModel ?? this._settings.ragEmbedModel,
                    cliHelperMode: message.cliHelperMode ?? this._settings.cliHelperMode,
                    cliHelperName: message.cliHelperName ?? this._settings.cliHelperName,
                    verifyBeforeDone: message.verifyBeforeDone ?? this._settings.verifyBeforeDone,
                    signCommits: message.signCommits ?? this._settings.signCommits,
                    signCommitsSkip: message.signCommitsSkip ?? this._settings.signCommitsSkip,
                    hybridEnabled: message.hybridEnabled ?? this._settings.hybridEnabled,
                    supportProvider: message.supportProvider ?? this._settings.supportProvider,
                    // Empty string from UI means "don't change" — preserve stored key
                    supportApiKey: (message.supportApiKey && message.supportApiKey.length > 0)
                        ? message.supportApiKey
                        : this._settings.supportApiKey,
                    supportModel: message.supportModel ?? this._settings.supportModel,
                    inlineCompletionEnabled: message.inlineCompletionEnabled ?? this._settings.inlineCompletionEnabled,
                    fixWithEucodeEnabled: message.fixWithEucodeEnabled ?? this._settings.fixWithEucodeEnabled,
                    customCommandsScope: message.customCommandsScope ?? this._settings.customCommandsScope,
                    hybridIntensity: (message.hybridIntensity ?? this._settings.hybridIntensity) as 25 | 50 | 75 | 100,
                    projectIntelEnabled: message.projectIntelEnabled ?? this._settings.projectIntelEnabled,
                    contextTokenBudget: typeof message.contextTokenBudget === 'number'
                        ? message.contextTokenBudget
                        : this._settings.contextTokenBudget,
                    jarvisEnabled: message.jarvisEnabled ?? this._settings.jarvisEnabled,
                    jarvisAutoSpeak: message.jarvisAutoSpeak ?? this._settings.jarvisAutoSpeak,
                    jarvisTtsVoice: message.jarvisTtsVoice ?? this._settings.jarvisTtsVoice,
                    jarvisTtsRate: message.jarvisTtsRate ?? this._settings.jarvisTtsRate,
                    voiceServerEnabled: message.voiceServerEnabled ?? this._settings.voiceServerEnabled,
                    voiceServerPort: message.voiceServerPort ?? this._settings.voiceServerPort,
                    voiceServerExposeNetwork: message.voiceServerExposeNetwork ?? this._settings.voiceServerExposeNetwork,
                    voicePairingToken: this._settings.voicePairingToken,  // never overridden by UI
                    whisperEndpoint: message.whisperEndpoint ?? this._settings.whisperEndpoint,
                    whisperModel: message.whisperModel ?? this._settings.whisperModel,
                    whisperLanguage: message.whisperLanguage ?? this._settings.whisperLanguage,
                    micDeviceIndex: message.micDeviceIndex ?? this._settings.micDeviceIndex,
                    wakeWordEnabled: message.wakeWordEnabled ?? this._settings.wakeWordEnabled,
                    wakeWord: message.wakeWord ?? this._settings.wakeWord,
                };
                await saveSettings(this._context, this._settings);
                vscode.commands.executeCommand('setContext', 'eucodeFixEnabled', this._settings.fixWithEucodeEnabled);
                webviewView.webview.postMessage({ command: 'config_saved' });
                pingAndNotify(this._settings);
                // React to JARVIS / voice server settings changes
                await startOrUpdateVoiceServer();
                await startOrUpdateWakeWord();
                return;
            }

            if (message?.command === 'set_hybrid') {
                this._settings = { ...this._settings, hybridEnabled: !!message.enabled };
                await saveSettings(this._context, this._settings);
                return;
            }

            // Webview captured audio via MediaRecorder, encoded as base64,
            // wants the extension to transcribe it via the local Whisper
            // (LM Studio). The webview can't fetch http://localhost from
            // inside a sandboxed Webview iframe reliably, so we do it here.
            if (message?.command === 'voice_transcribe') {
                try {
                    const base64 = String(message.audioBase64 || '');
                    if (!base64) {
                        webviewView.webview.postMessage({ command: 'voice_transcribe_result', requestId: message.requestId, ok: false, error: 'empty audio' });
                        return;
                    }
                    const audioBuf = Buffer.from(base64, 'base64');
                    const mimeType = String(message.mimeType || 'audio/webm');
                    const text = await transcribeViaWhisper(
                        this._settings.whisperEndpoint,
                        this._settings.whisperModel,
                        this._settings.whisperLanguage,
                        audioBuf,
                        mimeType
                    );
                    webviewView.webview.postMessage({ command: 'voice_transcribe_result', requestId: message.requestId, ok: true, text });
                } catch (e) {
                    webviewView.webview.postMessage({
                        command: 'voice_transcribe_result',
                        requestId: message.requestId,
                        ok: false,
                        error: e instanceof Error ? e.message : String(e),
                    });
                }
                return;
            }

            // Lists the OS audio input devices so the JARVIS config can show a
            // dropdown instead of a hardcoded default.
            if (message?.command === 'voice_list_devices') {
                try {
                    const bin = await AudioCapture.checkFfmpeg();
                    if (!bin) {
                        webviewView.webview.postMessage({
                            command: 'voice_devices_result',
                            ok: false,
                            error: 'ffmpeg nao encontrado. Instale com: brew install ffmpeg',
                            devices: [],
                        });
                        return;
                    }
                    const devices = await AudioCapture.listAudioDevices(bin);
                    webviewView.webview.postMessage({
                        command: 'voice_devices_result',
                        ok: true,
                        devices,
                        selected: this._settings.micDeviceIndex,
                    });
                } catch (e) {
                    webviewView.webview.postMessage({
                        command: 'voice_devices_result',
                        ok: false,
                        error: e instanceof Error ? e.message : String(e),
                        devices: [],
                    });
                }
                return;
            }

            // ── JARVIS: native mic capture via ffmpeg (outside the webview) ──
            // The webview cannot use getUserMedia (Electron blocks it). So the
            // webview asks the host to start/stop a native recording instead.
            if (message?.command === 'voice_record_start') {
                const jlog = (m: string) => {
                    console.log('[JARVIS]', m);
                    webviewView.webview.postMessage({ command: 'jarvis_log', text: m });
                };
                try {
                    const bin = await AudioCapture.checkFfmpeg();
                    if (!bin) {
                        webviewView.webview.postMessage({
                            command: 'voice_record_error',
                            error: 'ffmpeg nao encontrado. Instale com: brew install ffmpeg',
                        });
                        return;
                    }
                    if (!this._audioCapture) {
                        this._audioCapture = new AudioCapture(jlog, bin);
                    }
                    if (this._audioCapture.isRecording()) {
                        jlog('record_start ignorado — ja gravando');
                        return;
                    }
                    this._audioCapture.start(this._settings.micDeviceIndex);
                    webviewView.webview.postMessage({ command: 'voice_record_started' });
                } catch (e) {
                    webviewView.webview.postMessage({
                        command: 'voice_record_error',
                        error: e instanceof Error ? e.message : String(e),
                    });
                }
                return;
            }

            if (message?.command === 'voice_record_stop') {
                const jlog = (m: string) => {
                    console.log('[JARVIS]', m);
                    webviewView.webview.postMessage({ command: 'jarvis_log', text: m });
                };
                try {
                    if (!this._audioCapture || !this._audioCapture.isRecording()) {
                        webviewView.webview.postMessage({ command: 'voice_record_error', error: 'nao estava gravando' });
                        return;
                    }
                    const result = await this._audioCapture.stop();
                    jlog(`transcrevendo ${result.buffer.length} bytes (${result.mimeType})...`);
                    const text = await transcribeViaWhisper(
                        this._settings.whisperEndpoint,
                        this._settings.whisperModel,
                        this._settings.whisperLanguage,
                        result.buffer,
                        result.mimeType
                    );
                    jlog(`transcricao: "${text.slice(0, 80)}"`);
                    webviewView.webview.postMessage({ command: 'voice_record_result', ok: true, text });
                } catch (e) {
                    const msg = e instanceof Error ? e.message : String(e);
                    jlog(`record_stop erro: ${msg}`);
                    webviewView.webview.postMessage({ command: 'voice_record_result', ok: false, error: msg });
                }
                return;
            }

            // UI asks for pairing info (host:port and token) so it can show
            // a QR code or copy a connection URL for the mobile client.
            if (message?.command === 'voice_pairing_info') {
                const token = await ensurePairingToken();
                const localIps = getLocalIPv4Addresses();
                webviewView.webview.postMessage({
                    command: 'voice_pairing_info_result',
                    token,
                    port: this._settings.voiceServerPort,
                    running: !!this._voiceServer?.isRunning(),
                    bindAll: this._settings.voiceServerExposeNetwork,
                    localIps,
                });
                return;
            }

            if (message?.command === 'save_command') {
                const cmd: CustomCommand = {
                    command: String(message.commandName || '').trim(),
                    prompt: String(message.prompt || '').trim(),
                    description: message.description ? String(message.description).trim() : undefined,
                    autoMode: !!message.autoMode,
                    hybridMode: !!message.hybridMode,
                };
                const scope: CommandsScope = (message.scope === 'global' || message.scope === 'workspace')
                    ? message.scope
                    : this._settings.customCommandsScope;
                const result = await appendCommand(scope, cmd);
                webviewView.webview.postMessage({
                    command: 'save_command_result',
                    ok: result.ok,
                    error: result.error,
                    filePath: result.filePath,
                });
                if (result.ok) { pushCommandsToWebview(); }
                return;
            }

            if (message?.command === 'open_commands_file') {
                const scope: CommandsScope = (message.scope === 'global' || message.scope === 'workspace')
                    ? message.scope
                    : this._settings.customCommandsScope;
                const fp = getCommandsFilePath(scope);
                if (!fp) {
                    vscode.window.showWarningMessage('Eucode IA: abra um workspace para usar comandos em escopo workspace.');
                    return;
                }
                try {
                    require('fs').mkdirSync(require('path').dirname(fp), { recursive: true });
                    if (!require('fs').existsSync(fp)) {
                        require('fs').writeFileSync(fp, '[\n]\n', 'utf8');
                    }
                    const doc = await vscode.workspace.openTextDocument(fp);
                    await vscode.window.showTextDocument(doc, { preview: false });
                } catch (e) {
                    vscode.window.showErrorMessage(`Eucode IA: nao foi possivel abrir ${fp}: ${e instanceof Error ? e.message : String(e)}`);
                }
                return;
            }

            if (message?.command === 'change_commands_scope') {
                const next: CommandsScope = message.scope === 'global' ? 'global' : 'workspace';
                this._settings = { ...this._settings, customCommandsScope: next };
                await saveSettings(this._context, this._settings);
                rewatchCommands();
                pushCommandsToWebview();
                return;
            }

            if (message?.command === 'remember_decision') {
                const activeId = this._historyManager.getActiveId();
                if (!activeId) {
                    webviewView.webview.postMessage({ command: 'remember_decision_result', ok: false, error: 'Nenhuma sessao ativa.' });
                    return;
                }
                const result = rememberDecision(activeId, String(message.note || ''), 'user');
                webviewView.webview.postMessage({
                    command: 'remember_decision_result',
                    ok: result.ok,
                    error: result.reason,
                });
                return;
            }

            if (message?.command === 'open_memory_file') {
                const activeId = this._historyManager.getActiveId();
                if (!activeId) {
                    vscode.window.showWarningMessage('Eucode IA: nenhuma sessao ativa. Inicie um chat antes de abrir a memoria.');
                    return;
                }
                const fp = getSessionMemoryPath(activeId);
                if (!fp) {
                    vscode.window.showWarningMessage('Eucode IA: abra um workspace para usar memoria de sessao.');
                    return;
                }
                try {
                    require('fs').mkdirSync(require('path').dirname(fp), { recursive: true });
                    if (!require('fs').existsSync(fp)) {
                        require('fs').writeFileSync(fp, JSON.stringify({ sessionId: activeId, createdAt: Date.now(), updatedAt: Date.now(), approvedCommands: [], decisions: [] }, null, 2) + '\n', 'utf8');
                    }
                    const doc = await vscode.workspace.openTextDocument(fp);
                    await vscode.window.showTextDocument(doc, { preview: false });
                } catch (e) {
                    vscode.window.showErrorMessage(`Eucode IA: nao foi possivel abrir ${fp}: ${e instanceof Error ? e.message : String(e)}`);
                }
                return;
            }

            if (message?.command === 'confirm_write_response') {
                const resolve = this._pendingConfirms.get(message.id);
                if (resolve) { this._pendingConfirms.delete(message.id); resolve(message.approved === true); }
                return;
            }

            if (message?.command === 'confirm_command_response') {
                const resolve = this._pendingCommandConfirms.get(message.id);
                if (resolve) {
                    this._pendingCommandConfirms.delete(message.id);
                    resolve(message.decision as ConfirmCommandDecision ?? 'block');
                }
                return;
            }

            // Liga ou desliga na hora, inclusive com a tarefa em andamento. A
            // escolha vale para este projeto e sobrevive a recarga da janela.
            if (message?.command === 'set_auto') {
                this._autoMode = message.on === true;
                await this._context.workspaceState.update(AUTO_KEY, this._autoMode);
                return;
            }

            if (message?.command === 'stop') {
                this._abortController?.abort();
                return;
            }

            // inject_message fora de uma tarefa: ela terminou enquanto o usuario
            // enviava. Vale como um pedido novo.
            if ((message?.command !== 'user_input' && message?.command !== 'inject_message') || !message.text) { return; }

            const userMode: 'dev' | 'chat' = message.chatMode ? 'chat' : 'dev';
            if (this._busy) {
                this._sessionHistory = this._historyManager.append(this._sessionHistory, { role: 'user', content: message.text, timestamp: Date.now(), mode: userMode });
                const input: UserInput = { text: message.text, image: message.image ?? undefined };
                if (this._injectMessage) { this._injectMessage(input); } else { this._earlyMessages.push(input); }
                return;
            }
            this._busy = true;
            this._autoMode = !!message.autoMode;
            try {
                this._sessionHistory = this._historyManager.append(this._sessionHistory, { role: 'user', content: message.text, timestamp: Date.now(), hasImage: !!message.image, mode: userMode });

                const endpoint = buildApiEndpoint(this._settings);
                const authHeaders = buildAuthHeader(this._settings);
                // Resolução do modelo. MLX: o mlx_lm.server conhece o modelo pelo id
                // COMPLETO (ex: "mlx-community/Qwen2.5-...4bit"), mas o /v1/models dele
                // lista TODO o cache Hugging Face do usuário, não só o modelo carregado
                // — então resolveModelId só completa o prefixo "org/" quando falta, ou
                // usa o primeiro da lista quando o campo Modelo está vazio; um id
                // digitado explicitamente nunca é substituído por outro. Para os demais
                // provedores, mantém o comportamento anterior.
                let activeModel: string;
                if (this._settings.provider === 'mlx') {
                    const typed = this._settings.model?.trim() || '';
                    activeModel = (await resolveModelId(endpoint, authHeaders, typed)) || typed;
                } else {
                    activeModel = this._settings.model || DEFAULT_MODEL;
                }
                let response: string;

                // CHAT mode skips workspace mapping entirely — no "Mapeando workspace",
                // no "Abertos no editor", no diagnostics. The conversation is meant
                // to be free-form and not tied to the project.
                const isChat = userMode === 'chat';

                if (!isChat) {
                    notify('Mapeando workspace...');
                }
                const ctx = isChat
                    ? { openFiles: [], contextBlock: '', roots: [] as string[] }
                    : collectWorkspaceContext();
                if (!isChat && ctx.openFiles.length > 0) {
                    notify(`Abertos no editor: ${ctx.openFiles.map(f => f.name).join(', ')}`);
                }

                // Inclui diagnósticos do editor no bloco de contexto quando houver
                const diagnosticsBlock = isChat ? '' : collectDiagnostics();
                const fullContextBlock = [ctx.contextBlock, diagnosticsBlock].filter(Boolean).join('\n\n');

                if (!isChat) {
                    await this._mcp.refresh(MCP_WAIT_MS);
                    const { servers, errors } = this._mcp.getStatus();
                    const down = servers.filter(s => s.state === 'error').map(s => s.name);
                    if (down.length > 0) { notify(`MCP sem conexao: ${down.join(', ')}`); }
                    if (errors.length > 0) { notify(`MCP: ${errors[0]}`); }
                }

                const defaultCwd = getDefaultCwd(ctx.roots);
                const notifyCommandStart = (cmd: string) => webviewView.webview.postMessage({ command: 'command_start', cmd });
                const notifyCommandOutput = (chunk: string) => webviewView.webview.postMessage({ command: 'command_output', chunk });
                const notifyCommandEnd = (exitCode: number) => webviewView.webview.postMessage({ command: 'command_end', exitCode });
                const notifyStatus = (s: string) => {
                    notify(s);
                    if (s.toLowerCase().includes('aguardando sua resposta')) {
                        notifyUser('Processo rodando — aguardando sua resposta no chat', ['Abrir chat']);
                    }
                };

                this._abortController = new AbortController();
                this._injectMessage = null;
                webviewView.webview.postMessage({ command: 'agent_running', running: true });

                const notifyStreamChunk = (text: string) =>
                    webviewView.webview.postMessage({ command: 'stream_chunk', text });

                const notifyTelemetry = (metrics: { promptTokens: number; completionTokens: number; tokensPerSec: number; elapsedMs: number }) =>
                    webviewView.webview.postMessage({ command: 'telemetry', ...metrics });

                const notifyLiveTelemetry = (tokens: number, tokensPerSec: number, elapsedMs: number) =>
                    webviewView.webview.postMessage({ command: 'live_telemetry', tokens, tokensPerSec, elapsedMs });

                // Open the file the agent just wrote/edited in the editor so the
                // user sees the change live. Throttled per path — repeated touches
                // to the same file in quick succession only open once.
                const recentlyOpened = new Map<string, number>();
                const openFileInEditor = (absolutePath: string) => {
                    const now = Date.now();
                    const last = recentlyOpened.get(absolutePath) || 0;
                    if (now - last < 1500) { return; }
                    recentlyOpened.set(absolutePath, now);
                    vscode.workspace.openTextDocument(absolutePath).then(
                        doc => vscode.window.showTextDocument(doc, { preview: false, preserveFocus: true }),
                        () => { /* file may not exist yet (race) — ignore */ }
                    );
                };

                // Hybrid: when toggled on AND a key is configured, ship support
                // config + activity callback to the loop.
                const hybridConfig = (message.hybridMode && this._settings.supportApiKey)
                    ? {
                        enabled: true,
                        provider: this._settings.supportProvider,
                        apiKey: this._settings.supportApiKey,
                        model: this._settings.supportModel,
                    }
                    : undefined;
                const notifyHybridActivity = (evt: HybridActivityEvent) =>
                    webviewView.webview.postMessage({ command: 'hybrid_activity', ...evt });

                // Janela de contexto: a do usuario; senao a que o servidor local
                // carregou; senao o padrao do provedor.
                const configured = this._settings.contextTokenBudget;
                // O valor informado nunca passa do que esta carregado de verdade: o
                // LM Studio pode recarregar o modelo com uma janela menor.
                const loaded = await detectContextWindow(this._settings.provider, endpoint, authHeaders, activeModel);
                const contextBudget = clampContextBudget(configured > 0
                    ? Math.min(configured, loaded ?? configured)
                    : loaded ?? defaultContextBudgetForProvider(this._settings.provider));

                const { cliHelperMode, cliHelperName } = this._settings;
                const cli = cliHelperMode === 'off' || userMode === 'chat' || !vscode.workspace.isTrusted ? undefined
                    : (await detectCliHelpers()).find(h => cliHelperName === 'any' || h.name === cliHelperName);

                response = await runAgentLoop(
                    message.text, fullContextBlock, defaultCwd, endpoint, authHeaders,
                    this._sessionHistory, notifyStatus, notifyCommandStart, notifyCommandOutput, notifyCommandEnd,
                    makeConfirmWrite(), makeConfirmCommand(), getDiagnostics,
                    makeTodoUpdate(),
                    activeModel, !!message.autoMode,
                    this._abortController.signal,
                    (handler) => {
                        this._injectMessage = handler;
                        this._earlyMessages.splice(0).forEach(handler);
                    },
                    this._settings.provider,
                    this._settings.apiKey,
                    this._settings.enabledTools,
                    notifyStreamChunk,
                    notifyTelemetry,
                    this._settings.ragEnabled ? this._settings.ragEndpoint : undefined,
                    this._settings.ragEnabled ? this._settings.ragCollection : undefined,
                    notifyLiveTelemetry,
                    openFileInEditor,
                    hybridConfig,
                    notifyHybridActivity,
                    this._historyManager.getActiveId(),
                    !!message.chatMode,
                    this._settings.hybridIntensity,
                    this._settings.projectIntelEnabled,
                    this._settings.ragProvider,
                    this._settings.ragEnabled ? this._settings.ragEmbedHost : undefined,
                    this._settings.ragEnabled ? this._settings.ragEmbedModel : undefined,
                    contextBudget,
                    (name, toolArgs, output, success, image) => webviewView.webview.postMessage({ command: 'tool_result', name, args: toolArgs, output, success, image }),
                    this._mcp,
                    this._skills.access(() => webviewView.webview.postMessage(this._skills.state())),
                    ctx.roots,
                    {
                        windowLimit: configured > 0 ? configured : undefined,
                        windowUnknown: loaded === null,
                        image: message.image?.base64 ? message.image : undefined,
                        verify: this._settings.verifyBeforeDone,
                        isAuto: () => this._autoMode,
                        signSkip: this._settings.signCommits ? this._settings.signCommitsSkip : null,
                        cliHelper: cli ? { cli, ask: this._settings.cliHelperMode === 'ask' } : undefined,
                    }
                );
                this._abortController = null;
                this._injectMessage = null;
                webviewView.webview.postMessage({ command: 'agent_running', running: false });
                if (response && !response.startsWith('[INTERROMPIDO]')) {
                    notifyUser(response.includes('[CONTINUE_BUTTON]') ? 'A tarefa parou de avancar' : 'Tarefa concluida', ['Abrir chat']);
                }
                // [CONTINUE_BUTTON] e um sentinel de UI (o webview usa pra desenhar o
                // botao "Continuar") sem NENHUM significado para o modelo. Ele nunca
                // pode ir pro historico: buildMessagesFromHistory() reinjeta o texto
                // salvo aqui como contexto nas proximas rodadas, e um modelo local
                // pequeno que ve seu proprio turno anterior terminando nesse token
                // passa a imita-lo — leva a um loop degenerado repetindo a mesma
                // frase + "[CONTINUE_BUTTON]" ate esgotar os passos.
                const forHistory = response.replace(/\n*\[CONTINUE_BUTTON\]\s*$/, '');
                // Truncate long responses before saving to history to avoid inflating future prompts.
                const maxHistory = Math.min(4000, Math.max(400, Math.floor(contextBudget * 0.2)));
                const historySummary = forHistory.length > maxHistory ? forHistory.slice(0, maxHistory) + '...' : forHistory;
                this._sessionHistory = this._historyManager.append(this._sessionHistory, { role: 'assistant', content: historySummary, timestamp: Date.now(), mode: userMode });

                webviewView.webview.postMessage({ command: 'agent_response', text: response, mode: userMode });
            } catch (e) {
                // Sem isto o chat ficaria girando para sempre.
                webviewView.webview.postMessage({ command: 'agent_running', running: false });
                webviewView.webview.postMessage({ command: 'agent_response', text: `Erro inesperado: ${e instanceof Error ? e.message : String(e)}`, mode: userMode });
            } finally {
                this._busy = false;
                this._injectMessage = null;
                this._abortController = null;
                // So sobra algo aqui se a tarefa falhou antes de comecar.
                const leftover = this._earlyMessages.splice(0).map(m => m.text).join('\n');
                if (leftover) { webviewView.webview.postMessage({ command: 'voice_text_received', text: leftover }); }
            }
        }, undefined, this._context.subscriptions);
    }
}

// Quanto uma mensagem espera por servidores MCP que ainda estao conectando.
const MCP_WAIT_MS = 8000;
const AUTO_KEY = 'eucode.autoMode';
const MCP_TRUSTED_KEY = 'eucode.mcpTrustedServers';

const MCP_SAMPLE = `{
  "mcpServers": {
  }
}
`;

function getMcpConfigPath(scope: McpScope): string | null {
    return scope === 'workspace'
        ? getEucodePath(EUCODE_MCP_FILENAME)
        : path.join(os.homedir(), '.eucode', EUCODE_MCP_FILENAME);
}

const workspaceRoot = (): string => vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? '';

const mcpTrustKey = (entry: McpServerEntry): string =>
    crypto.createHash('sha256').update(`${workspaceRoot()}\0${entry.fingerprint}`).digest('hex');

// Le a lista na hora de gravar: outro servidor pode ter sido aprovado enquanto
// o dialogo estava aberto.
async function trustWorkspaceMcpServer(context: vscode.ExtensionContext, entry: McpServerEntry): Promise<void> {
    const trusted = context.globalState.get<string[]>(MCP_TRUSTED_KEY, []);
    await context.globalState.update(MCP_TRUSTED_KEY, [...new Set([...trusted, mcpTrustKey(entry)])]);
}

// Chave no cofre do VS Code (SecretStorage). Separada por pasta no workspace.
const mcpSecretKey = (scope: McpScope, id: string): string =>
    `eucode.mcp:${scope === 'workspace' ? workspaceRoot() : 'global'}:${id}`;

// Servidor definido no workspace so roda com o OK do usuario, lembrado por pasta
// + definicao exata. Mostra a definicao crua: e ela que diz o que sera executado
// e quais variaveis de ambiente serao lidas.
async function approveWorkspaceMcpServer(context: vscode.ExtensionContext, entry: McpServerEntry): Promise<boolean> {
    if (!vscode.workspace.isTrusted) { return false; }
    const key = mcpTrustKey(entry);
    if (context.globalState.get<string[]>(MCP_TRUSTED_KEY, []).includes(key)) { return true; }
    const choice = await vscode.window.showWarningMessage(
        `Este projeto quer usar o servidor MCP "${entry.name}". Permitir?`,
        {
            modal: true,
            detail: `Definido em .eucode/mcp.json. Permita apenas se voce confia neste projeto.\n\n${JSON.stringify(entry.config, null, 2)}`,
        },
        'Permitir'
    );
    if (choice !== 'Permitir') { return false; }
    await trustWorkspaceMcpServer(context, entry);
    return true;
}

async function openMcpConfig() {
    const picked = await vscode.window.showQuickPick([
        { label: 'Global', description: '~/.eucode/mcp.json — vale em todos os projetos', scope: 'global' as McpScope },
        { label: 'Workspace', description: '.eucode/mcp.json — so neste projeto', scope: 'workspace' as McpScope },
    ], { placeHolder: 'Qual configuracao de servidores MCP abrir?' });
    if (!picked) { return; }
    await openMcpConfigFile(picked.scope);
}

async function openMcpConfigFile(scope: McpScope) {
    const file = getMcpConfigPath(scope);
    if (!file) {
        vscode.window.showWarningMessage('Eucode IA: abra uma pasta para usar servidores MCP do workspace.');
        return;
    }
    try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        if (!fs.existsSync(file)) { fs.writeFileSync(file, MCP_SAMPLE, 'utf8'); }
        await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(file), { preview: false });
    } catch (e) {
        vscode.window.showErrorMessage(`Eucode IA: nao foi possivel abrir ${file}: ${e instanceof Error ? e.message : String(e)}`);
    }
}

export function activate(context: vscode.ExtensionContext) {
    console.log('Eucode-IA Plugin ativo.');

    const mcpOutput = vscode.window.createOutputChannel('Eucode IA — MCP');
    const mcp = new McpManager({
        getConfigPath: getMcpConfigPath,
        getCwd: () => vscode.workspace.workspaceFolders?.[0]?.uri.fsPath,
        approveWorkspaceServer: (entry) => approveWorkspaceMcpServer(context, entry),
        getSecret: (scope, id) => context.secrets.get(mcpSecretKey(scope, id)),
        onChange: () => provider.notifyMcpChanged(),
        log: (line) => mcpOutput.appendLine(line),
    });
    const mcpPanel = new McpPanel({
        manager: mcp,
        getConfigPath: getMcpConfigPath,
        trustWorkspaceServer: (entry) => trustWorkspaceMcpServer(context, entry),
        storeSecret: (scope, id, value) => context.secrets.store(mcpSecretKey(scope, id), value),
        deleteSecret: (scope, id) => context.secrets.delete(mcpSecretKey(scope, id)),
        openConfig: openMcpConfigFile,
        showLog: () => mcpOutput.show(),
    });
    const provider = new EucodeViewProvider(context, mcp, mcpPanel);
    context.subscriptions.push(
        mcpOutput,
        mcp,
        vscode.commands.registerCommand('eucode-ia.openMcpConfig', () => openMcpConfig()),
        vscode.commands.registerCommand('eucode-ia.mcpStatus', () => provider.showMcp()),
    );
    context.subscriptions.push(
        vscode.window.registerWebviewViewProvider(EucodeViewProvider.viewType, provider, {
            webviewOptions: { retainContextWhenHidden: true },
        })
    );

    context.subscriptions.push(
        vscode.commands.registerCommand('eucode-ia.activateAgent', () => {
            vscode.commands.executeCommand('eucode-ia.chatView.focus');
        })
    );

    context.subscriptions.push(
        vscode.commands.registerCommand('eucode-ia.openChat', () => {
            vscode.commands.executeCommand('eucode-ia.chatView.focus');
        })
    );

    // ── Editor features: inline completion + fix with eucode ──
    const getSettings = () => provider.getCurrentSettings();

    // Set the initial context key for the menu visibility (Fix with Eucode)
    vscode.commands.executeCommand('setContext', 'eucodeFixEnabled', getSettings().fixWithEucodeEnabled);

    // Register inline completion provider for ALL languages — provider itself
    // checks the setting at runtime and bails when disabled, so registering
    // once is enough (no need to dispose/reregister on toggle).
    context.subscriptions.push(
        vscode.languages.registerInlineCompletionItemProvider(
            { scheme: 'file' },
            new EucodeInlineCompletionProvider(getSettings)
        )
    );

    // Register code action provider (Quick Fix lightbulb + Refactor).
    context.subscriptions.push(
        vscode.languages.registerCodeActionsProvider(
            { scheme: 'file' },
            new EucodeFixCodeActionProvider(getSettings),
            { providedCodeActionKinds: EucodeFixCodeActionProvider.providedCodeActionKinds }
        )
    );

    // Register the fixWithEucode command (used by code action AND context menu).
    context.subscriptions.push(
        vscode.commands.registerCommand('eucode-ia.fixWithEucode', (uri?: vscode.Uri, range?: vscode.Range, diags?: vscode.Diagnostic[]) =>
            executeFixWithEucode(getSettings, uri, range, diags)
        )
    );

    context.subscriptions.push(
        vscode.commands.registerCommand('eucode-ia.indexRagWorkspace', () => executeIndexRagWorkspace(getSettings))
    );

    // Keep the Qdrant index close to what's actually on disk. Without this,
    // RAG context drifts stale the moment the agent (or the user) edits a
    // file that was indexed earlier — and stale context is exactly what
    // makes a local model hallucinate about code that no longer looks like
    // that. Best-effort and silent: never a toast on every save, only a
    // transient status-bar message on the ones that actually did something.
    context.subscriptions.push(
        vscode.workspace.onDidSaveTextDocument((doc) => reindexRagFile(doc.uri, getSettings))
    );
    context.subscriptions.push(
        vscode.workspace.onDidDeleteFiles((e) => e.files.forEach((uri) => removeRagFile(uri, getSettings)))
    );
    context.subscriptions.push(
        vscode.workspace.onDidRenameFiles((e) => e.files.forEach(({ oldUri, newUri }) => {
            removeRagFile(oldUri, getSettings);
            reindexRagFile(newUri, getSettings);
        }))
    );
}

function ragIndexOptionsFor(uri: vscode.Uri, settings: EucodeSettings): { workspaceRoot: string; provider: RagProvider; endpoint: string; collection: string; embedHost: string; embedModel: string } | null {
    if (!settings.ragEnabled || settings.ragProvider !== 'qdrant') { return null; }
    const root = vscode.workspace.getWorkspaceFolder(uri)?.uri.fsPath;
    if (!root) { return null; }
    return {
        workspaceRoot: root,
        provider: settings.ragProvider,
        endpoint: settings.ragEndpoint,
        collection: settings.ragCollection,
        embedHost: settings.ragEmbedHost,
        embedModel: settings.ragEmbedModel,
    };
}

async function reindexRagFile(uri: vscode.Uri, getSettings: () => EucodeSettings) {
    if (uri.scheme !== 'file') { return; }
    const settings = getSettings();
    const opts = ragIndexOptionsFor(uri, settings);
    if (!opts || !opts.embedHost || !opts.embedModel) { return; }
    try {
        const result = await indexSingleFileForRag(opts, uri.fsPath);
        if (result && result.chunksIndexed > 0) {
            vscode.window.setStatusBarMessage(`$(sync) Eucode IA: RAG atualizado (${path.basename(uri.fsPath)})`, 3000);
        }
    } catch {
        // Best-effort background sync — a down/unreachable embedding server
        // must not interrupt the user's normal save flow with an error toast.
    }
}

async function removeRagFile(uri: vscode.Uri, getSettings: () => EucodeSettings) {
    if (uri.scheme !== 'file') { return; }
    const opts = ragIndexOptionsFor(uri, getSettings());
    if (!opts) { return; }
    try {
        await removeFileFromRag(opts, uri.fsPath);
    } catch {
        // Same as above: best-effort, never surfaced to the user.
    }
}

// Reads the workspace and upserts its files into the configured Qdrant
// collection so the RAG query path (rag-client.ts) has real data to search.
async function executeIndexRagWorkspace(getSettings: () => EucodeSettings) {
    const settings = getSettings();
    if (settings.ragProvider !== 'qdrant') {
        vscode.window.showWarningMessage('Eucode IA: indexacao automatica so esta disponivel para o backend Qdrant. Selecione Qdrant nas configuracoes de RAG.');
        return;
    }
    const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (!root) {
        vscode.window.showWarningMessage('Eucode IA: abra uma pasta de workspace antes de indexar.');
        return;
    }

    await vscode.window.withProgress({
        location: vscode.ProgressLocation.Notification,
        title: 'Eucode IA — indexando workspace no Qdrant',
        cancellable: false,
    }, async (progress) => {
        try {
            const result = await indexWorkspaceForRag({
                workspaceRoot: root,
                provider: settings.ragProvider,
                endpoint: settings.ragEndpoint,
                collection: settings.ragCollection,
                embedHost: settings.ragEmbedHost,
                embedModel: settings.ragEmbedModel,
                onProgress: (p) => progress.report({ message: `${p.filesIndexed}/${p.filesScanned} arquivos, ${p.chunksIndexed} chunks` }),
            });
            const skippedNote = result.chunksSkipped > 0 ? ` (${result.chunksSkipped} chunks pulados)` : '';
            vscode.window.showInformationMessage(`Eucode IA: workspace indexado — ${result.filesIndexed} arquivos, ${result.chunksIndexed} chunks na collection "${settings.ragCollection}"${skippedNote}.`);
        } catch (err) {
            vscode.window.showErrorMessage(`Eucode IA: falha ao indexar para RAG — ${err instanceof Error ? err.message : String(err)}`);
        }
    });
}

export function deactivate() {}

// ── Voice helpers (used by the webview transcribe handler) ─────────────

import * as http from 'http';
import * as https from 'https';
import * as os from 'os';
import * as crypto from 'crypto';

// POSTs an audio buffer to LM Studio's OpenAI-compatible Whisper endpoint
// and returns the transcribed text. Self-contained — no third-party deps.
async function transcribeViaWhisper(
    endpoint: string,
    model: string,
    language: string,
    audio: Buffer,
    contentType: string
): Promise<string> {
    if (!endpoint) { throw new Error('Whisper endpoint nao configurado.'); }
    // Tenta os 2 paths em sequencia:
    //   /v1/audio/transcriptions  → LM Studio, faster-whisper-server, OpenAI
    //   /inference                → whisper.cpp standalone (whisper-server)
    const base = endpoint.replace(/\/+$/, '');
    const paths = ['/v1/audio/transcriptions', '/inference'];
    let lastError: Error | null = null;
    for (const p of paths) {
        try {
            return await postWhisperRequest(base + p, model, language, audio, contentType);
        } catch (e) {
            const err = e instanceof Error ? e : new Error(String(e));
            lastError = err;
            // 404 → tenta o proximo path. Outros erros (timeout, 500) param o loop.
            if (!/^Whisper 404/.test(err.message)) { break; }
        }
    }
    throw lastError || new Error('Whisper: nenhum path conhecido respondeu.');
}

function postWhisperRequest(
    url: string,
    model: string,
    language: string,
    audio: Buffer,
    contentType: string
): Promise<string> {
    const boundary = '----eucode' + crypto.randomBytes(16).toString('hex');
    const parts: Buffer[] = [];
    const push = (s: string) => parts.push(Buffer.from(s, 'utf8'));

    push(`--${boundary}\r\n`);
    push(`Content-Disposition: form-data; name="model"\r\n\r\n${model || 'whisper-1'}\r\n`);
    if (language) {
        push(`--${boundary}\r\n`);
        push(`Content-Disposition: form-data; name="language"\r\n\r\n${language}\r\n`);
    }
    const ext = contentType.includes('mp4') ? 'm4a' : contentType.includes('mpeg') ? 'mp3' : 'webm';
    push(`--${boundary}\r\n`);
    push(`Content-Disposition: form-data; name="file"; filename="audio.${ext}"\r\n`);
    push(`Content-Type: ${contentType}\r\n\r\n`);
    parts.push(audio);
    push(`\r\n--${boundary}--\r\n`);

    const body = Buffer.concat(parts);
    const parsedUrl = new URL(url);
    const transport = parsedUrl.protocol === 'https:' ? https : http;

    return new Promise((resolve, reject) => {
        const req = transport.request({
            method: 'POST',
            hostname: parsedUrl.hostname,
            port: parsedUrl.port || (parsedUrl.protocol === 'https:' ? 443 : 80),
            path: parsedUrl.pathname + parsedUrl.search,
            headers: {
                'Content-Type': `multipart/form-data; boundary=${boundary}`,
                'Content-Length': body.length,
            },
            timeout: 60000,
        }, res => {
            const chunks: Buffer[] = [];
            res.on('data', c => chunks.push(c as Buffer));
            res.on('end', () => {
                const raw = Buffer.concat(chunks).toString('utf8');
                if (res.statusCode && res.statusCode >= 400) {
                    return reject(new Error(`Whisper ${res.statusCode}: ${raw.slice(0, 200)}`));
                }
                try {
                    const json = JSON.parse(raw);
                    resolve(String(json.text || '').trim());
                } catch {
                    reject(new Error('Whisper response was not JSON'));
                }
            });
        });
        req.on('timeout', () => { req.destroy(); reject(new Error('Whisper request timeout (60s)')); });
        req.on('error', reject);
        req.write(body);
        req.end();
    });
}

// Lists non-internal IPv4 addresses so the UI can show "192.168.x.x" for
// pairing with mobile clients on the same LAN.
function getLocalIPv4Addresses(): string[] {
    const out: string[] = [];
    const ifaces = os.networkInterfaces();
    for (const name of Object.keys(ifaces)) {
        for (const info of ifaces[name] || []) {
            if (info.family === 'IPv4' && !info.internal) { out.push(info.address); }
        }
    }
    return out;
}
