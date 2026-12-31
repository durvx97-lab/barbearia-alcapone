import type { Expediente, Servico } from "./api";

// Endereço dentro do site, mesmo quando ele fica em uma pasta (GitHub Pages).
export const rota = (caminho: string) => import.meta.env.BASE_URL + caminho;

export const WHATSAPP = "5514999031036";
export const zap = (texto: string, numero = WHATSAPP) => `https://wa.me/${numero}?text=${encodeURIComponent(texto)}`;

export const NOMES = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const FUSO = "America/Sao_Paulo";

export const reais = (centavos: number) =>
  "R$\u00a0" + (centavos / 100).toLocaleString("pt-BR", { minimumFractionDigits: centavos % 100 ? 2 : 0 });
export const duracao = (m: number) =>
  m < 60 ? `${m} min` : `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, "0") : ""}`;

// Dias são sempre texto "AAAA-MM-DD" no fuso da barbearia, nunca do celular.
export const hoje = () => new Date().toLocaleDateString("en-CA", { timeZone: FUSO });
export const somar = (dia: string, n: number) => {
  const d = new Date(dia + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
// O calendário trabalha com Date local; só o dia importa.
export const diaDate = (dia: string) => new Date(+dia.slice(0, 4), +dia.slice(5, 7) - 1, +dia.slice(8));
export const dateDia = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const semana = (dia: string) => new Date(dia + "T12:00:00Z").getUTCDay();
export const diaMes = (dia: string) => `${dia.slice(8)}/${dia.slice(5, 7)}`;
export const diaDe = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: FUSO });
export const hora = (iso: string | Date) =>
  new Date(iso).toLocaleTimeString("pt-BR", { timeZone: FUSO, hour: "2-digit", minute: "2-digit" });

export function situacao(expediente: Expediente[]) {
  const dia = hoje(), agora = hora(new Date());
  const de = (d: string) => expediente.find(e => e.dia === semana(d) && e.abre);
  const h = de(dia);
  if (h && agora >= h.abre! && agora < h.fecha!) return `Aberto agora, até as ${h.fecha}`;
  if (h && agora < h.abre!) return `Abre hoje às ${h.abre}`;
  for (let i = 1; i < 8; i++) {
    const d = somar(dia, i), e = de(d);
    if (e) return `Fechado agora. Abre ${i === 1 ? "amanhã" : NOMES[semana(d)].toLowerCase()} às ${e.abre}`;
  }
  return "";
}

/* Combos: a escolha guarda só serviços simples. Corte + barba aparece e é
   cobrado como o combo. O banco refaz esta conta e é quem decide o valor. */
const nucleo = (todos: Servico[]) => new Set(todos.flatMap(s => s.partes ?? []));

export function resolver(todos: Servico[], escolha: string[]) {
  const n = nucleo(todos), partes = escolha.filter(id => n.has(id));
  const combo = todos.find(s => s.partes?.length === partes.length && s.partes.every(p => partes.includes(p)));
  return todos.filter(s => s === combo || (!s.partes && escolha.includes(s.id) && !(combo && n.has(s.id))));
}

export function tocar(todos: Servico[], escolha: string[], s: Servico) {
  if (!s.partes) return escolha.includes(s.id) ? escolha.filter(id => id !== s.id) : [...escolha, s.id];
  const n = nucleo(todos), semNucleo = escolha.filter(id => !n.has(id));
  return resolver(todos, escolha).includes(s) ? semNucleo : [...semNucleo, ...s.partes];
}
