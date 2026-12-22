"use strict";
// Modelo local costuma escrever o plano no texto e nao criar a lista de tarefas.
// Aqui o plano escrito vira a lista, sem depender dele.
Object.defineProperty(exports, "__esModule", { value: true });
exports.extractPlan = extractPlan;
const INTRO = /\b(?:plano|plan|passos|etapas|steps|pr[oó]ximas a[cç][oõ]es|vou (?:realizar|fazer|seguir|aplicar|executar))\b/i;
const NUMBERED = /^\s{0,3}(?:#+\s*)?(?:\*\*)?(?:(?:passo|etapa|step)\s+)?\d+\s*[.):-]\s*(.+)$/i;
const BULLET = /^\s{0,3}[-*•]\s+(?:\[[ x]\]\s*)?(.+)$/i;
const clean = (s) => s.replace(/\*\*|__|`/g, '').replace(/\s+/g, ' ').replace(/[\s:;.]+$/, '').trim();
const shorten = (s) => s.length <= 110 ? s : `${s.slice(0, 107).replace(/\s+\S*$/, '')}...`;
/** Etapas de um plano escrito em texto; vazio quando nao ha plano. */
function extractPlan(text) {
    const lines = text.replace(/```[\s\S]*?(?:```|$)/g, '').split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        const heading = /^#+\s|^\*\*.+\*\*:?$|:\W*$/.test(line);
        if (!heading || !INTRO.test(line) || NUMBERED.test(line)) {
            continue;
        }
        const steps = [];
        let marker = null;
        for (const next of lines.slice(i + 1)) {
            if (!next.trim()) {
                continue;
            }
            marker ?? (marker = NUMBERED.test(next) ? NUMBERED : BULLET);
            const m = marker.exec(next);
            if (m) {
                steps.push(shorten(clean(m[1])));
            }
            // Detalhe recuado de um item nao encerra a lista.
            else if (steps.length === 0 || !/^\s{2,}/.test(next)) {
                break;
            }
        }
        const found = steps.filter(s => s.length > 2);
        if (found.length >= 2) {
            return found.slice(0, 10);
        }
    }
    return [];
}
