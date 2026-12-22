import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { buildSkillFile, discoverSkills, ownSkillsDir, parseSkillCall, renderSkill, Skill, SkillAccess, writeSkillFile } from './skills';

// Lado do host da tela "Skills" do chat, e fonte das skills para o agente.
export class SkillsPanel {
    // Em pasta nao confiavel, skills do projeto (texto de terceiros que vira
    // instrucao) ficam de fora.
    private roots(): string[] {
        return vscode.workspace.isTrusted ? (vscode.workspace.workspaceFolders ?? []).map(f => f.uri.fsPath) : [];
    }

    private ownDirs(): SkillAccess['ownDirs'] {
        const root = this.roots()[0];
        return { global: ownSkillsDir(os.homedir()), workspace: root ? ownSkillsDir(root) : null };
    }

    access(onCreated?: () => void): SkillAccess {
        return { skills: discoverSkills(this.roots()), ownDirs: this.ownDirs(), onCreated };
    }

    // Instrucoes da skill chamada com /nome, para pedidos que nao passam pelo
    // loop do agente (imagem). Vazio quando nao e uma skill.
    instructionsFor(text: string, limit: number): string {
        const call = parseSkillCall(text, this.access().skills);
        try { return call ? renderSkill(call.skill, call.args, limit) : ''; } catch { return ''; }
    }

    state(): Record<string, unknown> {
        const { skills, ownDirs } = this.access();
        return {
            command: 'skills_state',
            skills: skills.map(s => ({ name: s.name, description: s.description, scope: s.scope, sources: s.sources, userInvocable: s.userInvocable, own: this.isOwn(s) })),
            hasWorkspace: ownDirs.workspace !== null,
        };
    }

    async handle(message: any, post: (m: Record<string, unknown>) => void): Promise<void> {
        try {
            switch (message.command) {
                case 'skills_open': break;
                case 'skills_create': {
                    const dirs = this.ownDirs();
                    const dir = message.scope === 'workspace' ? dirs.workspace : dirs.global;
                    if (!dir) { throw new Error('Abra uma pasta para criar uma skill do projeto.'); }
                    const { name, text } = buildSkillFile({ name: String(message.name ?? ''), description: String(message.description ?? ''), content: String(message.content ?? '') });
                    if (fs.existsSync(path.join(dir, name))) { throw new Error(`Ja existe uma skill "${name}" aqui.`); }
                    writeSkillFile(dir, name, text);
                    post({ command: 'skills_saved', name });
                    break;
                }
                case 'skills_file':
                    await vscode.window.showTextDocument(vscode.Uri.file(this.find(message.name).file), { preview: false });
                    return;
                case 'skills_remove': {
                    const skill = this.find(message.name);
                    if (!this.isOwn(skill)) { throw new Error('So da para excluir por aqui as skills do Eucode.'); }
                    const choice = await vscode.window.showWarningMessage(`Excluir a skill "${skill.name}"?`, { modal: true, detail: 'A pasta dela vai para a lixeira.' }, 'Excluir');
                    if (choice !== 'Excluir') { return; }
                    await vscode.workspace.fs.delete(vscode.Uri.file(skill.dir), { recursive: true, useTrash: true });
                    break;
                }
            }
            post(this.state());
        } catch (e) {
            post({ command: 'skills_error', error: e instanceof Error ? e.message : String(e) });
        }
    }

    private find(name: unknown): Skill {
        const skill = this.access().skills.find(s => s.name === name);
        if (!skill) { throw new Error('Skill nao encontrada. Atualize a lista.'); }
        return skill;
    }

    private isOwn(skill: Skill): boolean {
        const dirs = this.ownDirs();
        return [dirs.global, dirs.workspace].includes(path.dirname(skill.dir));
    }
}
