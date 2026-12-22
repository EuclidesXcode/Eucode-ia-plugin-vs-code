"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.refusesCli = exports.OFFER_FROM = exports.HAND_OFF_ABOVE = void 0;
exports.asksForCli = asksForCli;
exports.requestToScore = requestToScore;
exports.scoreTask = scoreTask;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
// Nota de 1 a 10 para o tamanho de uma tarefa. Acima de HAND_OFF_ABOVE ela vai
// para o CLI (Claude Code ou Codex), se o reforco estiver ligado. E uma soma de
// pontos com motivos, sem chamar modelo: sai na hora e da para conferir.
//
// Sao duas partes. O PEDIDO da a nota inicial; o TRABALHO medido durante a tarefa
// (plano, arquivos, passos, tempo) corrige o que o texto nao mostrava.
exports.HAND_OFF_ABOVE = 7;
/** A partir daqui o modelo local tambem pode pedir ajuda por conta propria. */
exports.OFFER_FROM = 5;
const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const CHANGE = /\b(cri(a|e|ar|em)|faz(er)?|faca|adicion\w+|inclu\w+|implement\w+|corrij\w+|corrig\w+|consert\w+|ajust\w+|acert\w+|alter\w+|mud(a|e|ar)|troc\w+|troqu\w+|remov\w+|atualiz\w+|melhor(a|e|ar)|refator\w+|reescrev\w+|migr\w+|convert\w+|integr\w+|desenvolv\w+|mont(a|e|ar)|constru\w+|ger(a|e|ar)|coloc\w+|coloqu\w+|deix(a|e|ar)|traduz\w*|otimiz\w+|quero|preciso|build|create|add|fix|implement|refactor|rewrite|migrate|change|update)\b/g;
const ASK_ONLY = /^\W*(o que|oque|qual|quais|como|por ?que|porque|quando|onde|quem|quanto|sera que|existe|tem|esse|essa|isso|expli\w+|analis\w+|resum\w+|list\w+|mostr\w+|descrev\w+|me (diga|diz|explic\w+)|what|why|how|where|explain|show|list)\b/;
const OPERATION = /^\W*(pode )?(commit\w*|comit\w*|push|publi\w+|sub(a|ir|e)|envi\w+|instal\w+|rod(a|e|ar)|execut\w+|test(a|e|ar)|abr(a|e|ir)|inici\w+|par(a|e|ar))\b/;
const HEAVY = /\b(refator\w*|refactor\w*|reescrev\w*|rewrite|migr(a|e|ar|acao|ate)|convert\w+|arquitetura|reestrutur\w*|do zero|from scratch)\b/;
const WHOLE = /\b(projeto|sistema|app|aplicativo|aplicacao|plataforma|site|codebase|saas)\b/;
const MANY = /\b(tod[oa]s? [oa]s|cada (um|uma)|vari[oa]s|divers[oa]s|muit[oa]s|all( the)?)\b.{0,25}\b(arquiv\w+|modul\w+|componente\w*|tela\w*|pagina\w*|servico\w*|rota\w*|endpoint\w*|teste\w*|files|pages|screens|components)\b|\b(projeto|sistema|app|aplicativo|site|modulo) (inteir[oa]|complet[oa]|tod[oa])\b/;
const FEATURE = /\b(cri|implement|desenvolv|adicion|coloc|constru|mont|faz|faca|quero|preciso|integr|build|create|add)\w*\b.{0,60}\b(tela|pagina|modulo|sistema|app|aplicativo|site|dashboard|painel|crud|api|endpoint|integracao|login|cadastro|relatorio|carrinho|checkout|chat|servico|funcionalidade|opcao|feature|page|screen)\b/;
const SMALL = /\b(so|somente|apenas|just|only)\b.{0,40}\b(ajust\w+|acert\w+|troc\w+|mud\w+|corrig\w+|cor|cores|texto|titulo|nome|label|icone|margem|espaco)\b|\b(typo|erro de digitacao|uma linha|renome\w+)\b/;
// Partes do sistema que o pedido atravessa.
const AREAS = [
    /\b(tela\w*|pagina\w*|layout|css|componente\w*|formulario\w*|botao|botoes|front\w*|interface|dashboard|painel|responsiv\w+|ui)\b/,
    /\b(api\w*|endpoint\w*|rota\w*|back ?end|servidor|controller\w*|servico\w*|webhook\w*|server)\b/,
    /\b(banco|tabela\w*|migration\w*|sql|postgres\w*|mysql|mongo\w*|supabase|prisma|schema|database)\b/,
    /\b(login|autentica\w+|permiss\w+|autoriza\w+|jwt|oauth|senha\w*|auth)\b/,
    /\b(teste\w* (unitari\w+|automat\w+|e2e|de integracao)|(com|e|escrev\w+|cri\w+) (os )?testes|cobertura|tests)\b/,
    /\b(deploy|docker\w*|pipeline|ci\/cd|github actions|kubernetes|infra\w*)\b/,
    /\b(pagamento\w*|stripe|pix|e-?mail\w*|notifica\w+|upload\w*|integracao com|fila\w*|websocket\w*|tempo real)\b/,
];
const CONTINUE = /^\W*(ok|certo|sim|agora|pode|consegue|entao|e|ja)?\W*(pode |da(r)? )?(continu\w*|retom\w*|prossig\w*|segu(e|ir)|sequencia|tent\w+ de novo|de novo|termin\w+|finaliz\w+)\b/;
const steps = (value, table) => table.reduce((p, [from, points]) => value >= from ? points : p, 0);
/** "Nao use o Claude", "faca sem o CLI": o usuario quer so o modelo local. */
const refusesCli = (text) => /\b(nao|sem|nunca|evite)\b[^.,;]{0,25}\b(claude|codex|cli)\b(?!\.)/.test(plain(text));
exports.refusesCli = refusesCli;
/** O usuario pediu o CLI pelo nome? "CLAUDE.md" nao conta. */
function asksForCli(text) {
    const t = plain(text);
    // "integre o chat com o Claude" fala do produto, nao de quem faz o trabalho.
    if (ASK_ONLY.test(t) || (0, exports.refusesCli)(text) || /\b(integr\w+|conect\w+|api|sdk)\b/.test(t)) {
        return false;
    }
    return /\b(us(a|e|ar|ando)|utiliz\w+|cham(a|e|ar)|pec(a|o)|pede|deleg\w+|mand(a|e|ar)|pass(a|e|ar)|entreg\w+|com|via|pelo|pela)\s+((isso|tudo|tarefa)\s+)?((o|a|ao|pro|pra|para|por)\s+)?((o|a)\s+)?(claude|codex|cli)\b(?!\.)/.test(t);
}
/** "Continua" sozinho nao diz o tamanho: vale o ultimo pedido de verdade. */
function requestToScore(prompt, earlier) {
    if (prompt.length > 160 || !CONTINUE.test(plain(prompt))) {
        return prompt;
    }
    const before = [...earlier].reverse().find(t => t.trim() && !CONTINUE.test(plain(t)));
    return before ? `${before}\n${prompt}` : prompt;
}
/** Arquivos do projeto citados no texto, com o tamanho. */
function citedFiles(text, root) {
    let count = 0, bytes = 0;
    for (const name of new Set(text.match(/[\w@.()[\]/\\-]+\.[a-z]{1,6}\b/gi)?.slice(0, 30) ?? [])) {
        const full = path.resolve(root, name);
        const rel = path.relative(root, full);
        if (rel.startsWith('..') || path.isAbsolute(rel)) {
            continue;
        }
        try {
            const s = fs.statSync(full);
            if (s.isFile()) {
                count++;
                bytes += s.size;
            }
        }
        catch { /* nao existe */ }
    }
    return { count, bytes };
}
function scoreTask(request, root, work = { planItems: 0, filesChanged: 0, steps: 0, modelMinutes: 0 }) {
    const text = plain(request);
    const parts = [];
    const add = (points, why) => { if (points !== 0) {
        parts.push({ points, why });
    } };
    // ── O pedido ──
    const heavy = HEAVY.test(text);
    if (heavy) {
        add(4, 'refatoracao, migracao ou reescrita');
    }
    if (heavy && WHOLE.test(text) || MANY.test(text)) {
        add(3, 'atinge o projeto ou muitos arquivos');
    }
    if (!heavy && FEATURE.test(text)) {
        add(2, 'funcionalidade nova');
    }
    const areas = AREAS.filter(r => r.test(text)).length;
    add(steps(areas, [[2, 1], [3, 3], [4, 5]]), `${areas} partes do sistema`);
    const items = (request.match(/^\s*(?:[-*•]|\d+[.)])\s+\S/gm) ?? []).length;
    const actions = Math.max(items, new Set(text.match(CHANGE) ?? []).size);
    add(steps(actions, [[3, 1], [5, 2], [8, 3]]), `${actions} pedidos no texto`);
    const words = text.split(/\s+/).length;
    add(steps(words, [[80, 1], [200, 2]]), 'pedido detalhado');
    const cited = citedFiles(request, root);
    add(steps(cited.count, [[3, 1], [6, 2]]), `${cited.count} arquivos citados`);
    add(steps(cited.bytes, [[20000, 1], [60000, 2]]), 'arquivos grandes');
    if (SMALL.test(text)) {
        add(-2, 'ajuste pontual');
    }
    // ── O trabalho ate aqui ──
    add(steps(work.planItems, [[4, 1], [6, 2], [9, 3]]), `plano com ${work.planItems} itens`);
    add(steps(work.filesChanged, [[3, 1], [6, 2], [10, 3]]), `${work.filesChanged} arquivos alterados`);
    add(steps(work.steps, [[25, 1], [50, 2]]), `${work.steps} passos`);
    add(steps(work.modelMinutes, [[4, 1], [8, 3], [15, 5]]), `${Math.round(work.modelMinutes)} min de modelo local`);
    let score = 1 + parts.reduce((n, p) => n + p.points, 0);
    // Pergunta ou operacao simples nao e trabalho para o CLI, por mais que cite o
    // sistema inteiro. Se ja alterou arquivos, deixou de ser so isso.
    if (work.filesChanged === 0) {
        const changes = (text.match(CHANGE) ?? []).length;
        if (ASK_ONLY.test(text) && changes === 0) {
            score = Math.min(score, 3);
        }
        else if (OPERATION.test(text) && !heavy && !FEATURE.test(text)) {
            score = Math.min(score, 4);
        }
    }
    return {
        score: Math.max(1, Math.min(10, score)),
        reasons: parts.filter(p => p.points > 0).sort((a, b) => b.points - a.points).slice(0, 3).map(p => p.why),
    };
}
