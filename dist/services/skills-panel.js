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
exports.SkillsPanel = void 0;
const fs = __importStar(require("fs"));
const os = __importStar(require("os"));
const path = __importStar(require("path"));
const vscode = __importStar(require("vscode"));
const skills_1 = require("./skills");
// Lado do host da tela "Skills" do chat, e fonte das skills para o agente.
class SkillsPanel {
    // Em pasta nao confiavel, skills do projeto (texto de terceiros que vira
    // instrucao) ficam de fora.
    roots() {
        return vscode.workspace.isTrusted ? (vscode.workspace.workspaceFolders ?? []).map(f => f.uri.fsPath) : [];
    }
    ownDirs() {
        const root = this.roots()[0];
        return { global: (0, skills_1.ownSkillsDir)(os.homedir()), workspace: root ? (0, skills_1.ownSkillsDir)(root) : null };
    }
    access(onCreated) {
        return { skills: (0, skills_1.discoverSkills)(this.roots()), ownDirs: this.ownDirs(), onCreated };
    }
    // Instrucoes da skill chamada com /nome, para pedidos que nao passam pelo
    // loop do agente (imagem). Vazio quando nao e uma skill.
    instructionsFor(text, limit) {
        const call = (0, skills_1.parseSkillCall)(text, this.access().skills);
        try {
            return call ? (0, skills_1.renderSkill)(call.skill, call.args, limit) : '';
        }
        catch {
            return '';
        }
    }
    state() {
        const { skills, ownDirs } = this.access();
        return {
            command: 'skills_state',
            skills: skills.map(s => ({ name: s.name, description: s.description, scope: s.scope, sources: s.sources, userInvocable: s.userInvocable, own: this.isOwn(s) })),
            hasWorkspace: ownDirs.workspace !== null,
        };
    }
    async handle(message, post) {
        try {
            switch (message.command) {
                case 'skills_open': break;
                case 'skills_create': {
                    const dirs = this.ownDirs();
                    const dir = message.scope === 'workspace' ? dirs.workspace : dirs.global;
                    if (!dir) {
                        throw new Error('Abra uma pasta para criar uma skill do projeto.');
                    }
                    const { name, text } = (0, skills_1.buildSkillFile)({ name: String(message.name ?? ''), description: String(message.description ?? ''), content: String(message.content ?? '') });
                    if (fs.existsSync(path.join(dir, name))) {
                        throw new Error(`Ja existe uma skill "${name}" aqui.`);
                    }
                    (0, skills_1.writeSkillFile)(dir, name, text);
                    post({ command: 'skills_saved', name });
                    break;
                }
                case 'skills_file':
                    await vscode.window.showTextDocument(vscode.Uri.file(this.find(message.name).file), { preview: false });
                    return;
                case 'skills_remove': {
                    const skill = this.find(message.name);
                    if (!this.isOwn(skill)) {
                        throw new Error('So da para excluir por aqui as skills do Eucode.');
                    }
                    const choice = await vscode.window.showWarningMessage(`Excluir a skill "${skill.name}"?`, { modal: true, detail: 'A pasta dela vai para a lixeira.' }, 'Excluir');
                    if (choice !== 'Excluir') {
                        return;
                    }
                    await vscode.workspace.fs.delete(vscode.Uri.file(skill.dir), { recursive: true, useTrash: true });
                    break;
                }
            }
            post(this.state());
        }
        catch (e) {
            post({ command: 'skills_error', error: e instanceof Error ? e.message : String(e) });
        }
    }
    find(name) {
        const skill = this.access().skills.find(s => s.name === name);
        if (!skill) {
            throw new Error('Skill nao encontrada. Atualize a lista.');
        }
        return skill;
    }
    isOwn(skill) {
        const dirs = this.ownDirs();
        return [dirs.global, dirs.workspace].includes(path.dirname(skill.dir));
    }
}
exports.SkillsPanel = SkillsPanel;
