// Demonstração: imita só as partes do supabase-js que o site usa.
// Tudo acontece no navegador de quem está vendo; nada sai para a internet.
import type { SupabaseClient } from "@supabase/supabase-js";

const SESSAO = "alcapone.demo";
// Uma conta para cada nível de acesso (as mesmas de scripts/base.mjs).
const CONTAS: Record<string, string> = {
  "equipe@teste.local": "00000000-0000-4000-8000-000000000001",
  "gerente@teste.local": "00000000-0000-4000-8000-000000000002",
  "funcionario@teste.local": "00000000-0000-4000-8000-000000000003",
};
const banco = () => import("./banco");
type Pessoa = { id: string; email: string };
const ler = (): Pessoa | null => JSON.parse(localStorage.getItem(SESSAO) ?? "null");
const entrar = (p: Pessoa) => { localStorage.setItem(SESSAO, JSON.stringify(p)); return { data: { session: { user: p } }, error: null }; };

export const criarDemo = () => ({
  async rpc(funcao: string, args: Record<string, unknown>) {
    try { return { data: await (await banco()).rpc(funcao, args, ler()?.id ?? null), error: null }; }
    catch (e) { const x = e as { code?: string; message: string }; return { data: null, error: { code: x.code, message: x.message } }; }
  },
  functions: {
    async invoke(_: string, { body }: { body: { codigo: string; simular?: boolean } }) { return { data: await (await banco()).pix(body), error: null }; },
  },
  auth: {
    async getSession() { const user = ler(); return { data: { session: user && { user } }, error: null }; },
    async signInWithOtp() { return { data: {}, error: null }; },
    async verifyOtp({ email, token }: { email: string; token: string }) {
      if (token !== import.meta.env.VITE_TESTE_CODIGO) return { data: {}, error: { code: "otp_expired" } };
      const e = email.toLowerCase();
      return entrar({ id: await (await banco()).cliente(e), email: e });
    },
    async signInWithPassword({ email, password }: { email: string; password: string }) {
      return CONTAS[email] && password === import.meta.env.VITE_DEMO_SENHA
        ? entrar({ id: CONTAS[email], email }) : { data: {}, error: { code: "invalid_credentials" } };
    },
    async signOut() { localStorage.removeItem(SESSAO); return { error: null }; },
  },
}) as unknown as SupabaseClient;
