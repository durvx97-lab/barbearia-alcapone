import { createClient } from "@supabase/supabase-js";
import { criarDemo } from "./demo/supabase";

// Todas as regras ficam nas funções do banco (supabase/migrations).
// O app Android deve chamar estas mesmas funções.

export type Servico = { id: string; grupo: string; nome: string; preco: number; minutos: number; partes: string[] | null };
export type ServicoPainel = Servico & { ativo: boolean };
export type Produto = { id: number; nome: string; preco: number; esgotado?: boolean };
export type ProdutoPainel = Produto & { ativo: boolean; imagem?: string | null };
export type TipoEstoque = "entrada" | "venda" | "contagem";
// estoque nulo = quantidade não controlada
export type ItemEstoque = { id: number; nome: string; estoque: number | null; imagem: string | null };
export type EstoqueDados = {
  produtos: ItemEstoque[];
  movimentos: { id: number; nome: string; tipo: TipoEstoque | "estorno"; quantidade: number; saldo: number; quando: string }[];
};
export type TipoVenda = "servico" | "produto";
// id nulo = veio de um horário concluído na agenda
export type Registro = { id: number | null; profissional_id: string | null; tipo: TipoVenda; nome: string; cliente: string | null; quantidade: number; preco: number; desconto: number; total: number; quando: string };
export type VendasDia = { registros: Registro[] };
export type LinhaBalanco = { dia: string; profissional_id: string | null; tipo: TipoVenda; nome: string; quantidade: number; total: number };
// pendentes: o profissional de cada horário que passou sem ser concluído
export type Balanco = { linhas: LinhaBalanco[]; pendentes: string[] };
// 1 funcionário, 2 gerente, 3 dono. Quem decide é o banco; a tela só esconde o que não dá para usar.
export type Nivel = 1 | 2 | 3;
export type Acesso = { id: string; email: string; nivel: Nivel; eu: boolean };
export type Profissional = { id: string; nome: string };
export type Expediente = { dia: number; abre: string | null; fecha: string | null };
export type Dados = { servicos: Servico[]; produtos: Produto[]; profissionais: Profissional[]; expediente: Expediente[]; pix?: PixConfig };
// Pagamento antecipado, opcional. desconto em %
export type PixConfig = { ativo: boolean; desconto: number };
export type CobrancaPix = { valor: number; copia: string; vence: string };
export type Devolucao = { id: string; valor: number; nome: string; telefone: string | null; inicio: string; cancelado: boolean };
export type Status = "confirmado" | "concluido" | "faltou" | "cancelado";
export type Agendamento = {
  codigo: string; nome: string; profissional: string; inicio: string; fim: string;
  total: number; status: Status; itens: { nome: string; preco: number }[];
  pix?: { estado: "oferta" | "pago" | "devolver" | "devolvido"; valor: number; desconto?: number } | null;
};
export type Cliente = {
  id: string; profissional_id: string; nome: string; telefone: string | null;
  inicio: string; fim: string; total: number; status: Status; servicos: string;
  tanto_faz: boolean; atendido_por: string | null;
  pago?: number | null; // valor recebido pelo Pix
  lembrete?: "enviando" | "enviado" | "falhou" | null; lembrete_erro?: string | null;
};
export type Esquecido = { id: string; profissional_id: string; tanto_faz: boolean; nome: string; inicio: string; total: number; servicos: string };
export type Bloqueio = { id: string; profissional_id: string | null; inicio: string; fim: string; motivo: string };
export type Dia = { agendamentos: Cliente[]; bloqueios: Bloqueio[] };

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const chave = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
export const supabase = import.meta.env.MODE === "demo" ? criarDemo() : url && chave ? createClient(url, chave) : null;

// Só neste computador (npm run dev), enquanto o banco de verdade não tem o Pix: mostra um QR Code fictício.
export const PIX_FICTICIO = import.meta.env.MODE === "development";

async function chamar<T>(funcao: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!supabase) throw new Error("O site ainda não está ligado ao Supabase. Preencha o arquivo .env.local.");
  const { data, error } = await supabase.rpc(funcao, args);
  if (error) {
    // P0001 e 42501 vêm das nossas funções, já escritos para quem está lendo.
    if (error.code === "P0001" || error.message.startsWith("Acesso só")) throw new Error(error.message);
    console.error(funcao, error);
    if (error.code === "PGRST202") throw new Error("Esta parte ainda não está ligada no banco de verdade.");
    throw new Error("Não deu para falar com a agenda. Confira a internet e tente de novo.");
  }
  return data as T;
}

// Função do servidor: só ela tem a chave do provedor de pagamento.
async function cobrar(corpo: { codigo: string; simular?: boolean }): Promise<CobrancaPix> {
  const { data, error } = await supabase!.functions.invoke("pix", { body: corpo });
  if (error || data?.erro) {
    if (error) console.error("pix", error);
    throw new Error(data?.erro ?? "Não deu para gerar o Pix agora. Tente de novo ou pague na barbearia.");
  }
  return data;
}

// Código de 6 números por e-mail (Supabase Auth; o Resend entrega).
function erroCodigo(e: { code?: string; status?: number }) {
  if (e.code === "otp_expired") return new Error("Código errado ou vencido. Confira ou peça outro.");
  if (e.code === "over_email_send_rate_limit" || e.code === "over_request_rate_limit" || e.status === 429)
    return new Error("Muitos pedidos seguidos. Espere um pouco e tente de novo.");
  if (e.code === "email_address_invalid" || e.code === "validation_failed") return new Error("Confira o e-mail.");
  console.error("codigo", e);
  return new Error("Não deu para validar o e-mail agora. Tente de novo ou chame a barbearia no WhatsApp.");
}
export const emailValido = (e: string) => /^\S+@\S+\.\S{2,}$/.test(e.trim());
export const conta = {
  email: async () => (await supabase?.auth.getSession())?.data.session?.user.email ?? null,
  enviarCodigo: async (email: string) => {
    if (!supabase) throw new Error("O site ainda não está ligado ao Supabase.");
    const { error } = await supabase.auth.signInWithOtp({ email: email.trim() });
    if (error) throw erroCodigo(error);
  },
  validar: async (email: string, codigo: string) => {
    const { error } = await supabase!.auth.verifyOtp({ email: email.trim(), token: codigo, type: "email" });
    if (error) throw erroCodigo(error);
  },
  sair: async () => { await supabase?.auth.signOut({ scope: "local" }); },
};

export const api = {
  dados: () => chamar<Dados>("site_dados"),
  fotos: () => chamar<Record<string, string>>("produtos_fotos"),
  livres: (dia: string, servicos: string[], profissional: string | null) =>
    chamar<{ inicio: string }[]>("horarios_livres", { p_dia: dia, p_servicos: servicos, p_profissional: profissional })
      .then(l => l.map(x => x.inicio)),
  agendar: (p: { servicos: string[]; inicio: string; nome: string; telefone: string; profissional: string | null }) =>
    chamar<Agendamento>("agendar", {
      p_servicos: p.servicos, p_inicio: p.inicio, p_nome: p.nome, p_telefone: p.telefone, p_profissional: p.profissional,
    }),
  ver: (codigo: string) => chamar<Agendamento | null>("ver_agendamento", { p_codigo: codigo }),
  meus: () => chamar<Agendamento[]>("meus_horarios"),
  cancelar: (codigo: string) => chamar<Agendamento>("cancelar_agendamento", { p_codigo: codigo }),

  pix: (codigo: string) => cobrar({ codigo }),
  simularPix: (codigo: string) => cobrar({ codigo, simular: true }),
  pixDevolver: () => chamar<Devolucao[]>("painel_pix_devolver"),
  pixDevolvido: (id: string) => chamar<void>("painel_pix_devolvido", { p_id: id }),
  salvarPix: (p: PixConfig) => chamar<void>("painel_salvar_pix", { p_ativo: p.ativo, p_desconto: p.desconto }),

  ehEquipe: () => chamar<boolean>("eh_equipe"),
  nivel: () => chamar<Nivel>("meu_nivel"),
  equipe: () => chamar<Acesso[]>("painel_equipe"),
  salvarAcesso: (email: string, nivel: Nivel) => chamar<void>("painel_salvar_acesso", { p_email: email, p_nivel: nivel }),
  removerAcesso: (id: string) => chamar<void>("painel_remover_acesso", { p_id: id }),
  dia: (dia: string) => chamar<Dia>("painel_dia", { p_dia: dia }),
  esquecidos: () => chamar<Esquecido[]>("painel_esquecidos"),
  concluir: (id: string, profissional: string) => chamar<void>("painel_concluir", { p_id: id, p_profissional: profissional }),
  status: (id: string, status: Exclude<Status, "concluido">) => chamar<void>("painel_status", { p_id: id, p_status: status }),
  bloquear: (dia: string, de: string | null, ate: string | null, profissional: string | null, motivo: string) =>
    chamar<number>("painel_bloquear", { p_dia: dia, p_de: de, p_ate: ate, p_profissional: profissional, p_motivo: motivo }),
  desbloquear: (id: string) => chamar<void>("painel_desbloquear", { p_id: id }),
  servicos: () => chamar<ServicoPainel[]>("painel_servicos"),
  salvarServico: (s: ServicoPainel) =>
    chamar<void>("painel_salvar_servico", { p_id: s.id, p_preco: s.preco, p_minutos: s.minutos, p_ativo: s.ativo }),
  criarServico: (s: { grupo: string; nome: string; preco: number; minutos: number }) =>
    chamar<ServicoPainel>("painel_criar_servico", { p_grupo: s.grupo, p_nome: s.nome, p_preco: s.preco, p_minutos: s.minutos }),
  removerServico: (id: string) => chamar<void>("painel_remover_servico", { p_id: id }),
  produtos: () => chamar<ProdutoPainel[]>("painel_produtos"),
  criarProduto: (p: { nome: string; preco: number }) => chamar<ProdutoPainel>("painel_criar_produto", { p_nome: p.nome, p_preco: p.preco }),
  salvarProduto: (p: ProdutoPainel) => chamar<void>("painel_salvar_produto", { p_id: p.id, p_preco: p.preco, p_ativo: p.ativo }),
  fotoProduto: (id: number, imagem: string | null) => chamar<void>("painel_foto_produto", { p_id: id, p_imagem: imagem }),
  removerProduto: (id: number) => chamar<void>("painel_remover_produto", { p_id: id }),
  estoque: () => chamar<EstoqueDados>("painel_estoque"),
  moverEstoque: (id: number, tipo: TipoEstoque, quantidade: number | null) =>
    chamar<number | null>("painel_mover_estoque", { p_id: id, p_tipo: tipo, p_quantidade: quantidade }),
  vendas: (dia: string) => chamar<VendasDia>("painel_vendas", { p_dia: dia }),
  registrar: (tipo: TipoVenda, item: string, quantidade: number, dia: string, profissional: string | null, desconto: number) =>
    chamar<void>("painel_registrar", { p_tipo: tipo, p_item: item, p_quantidade: quantidade, p_dia: dia, p_profissional: profissional, ...(desconto && { p_desconto: desconto }) }),
  editarVenda: (id: number, quantidade: number, desconto: number, profissional: string | null) =>
    chamar<void>("painel_editar_venda", { p_id: id, p_quantidade: quantidade, p_desconto: desconto, p_profissional: profissional }),
  removerVenda: (id: number) => chamar<void>("painel_remover_venda", { p_id: id }),
  balanco: (de: string, ate: string) => chamar<Balanco>("painel_balanco", { p_de: de, p_ate: ate }),
  salvarExpediente: (e: Expediente) =>
    chamar<void>("painel_salvar_expediente", { p_dia: e.dia, p_abre: e.abre, p_fecha: e.fecha }),
};
