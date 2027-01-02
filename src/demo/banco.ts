import { PGliteWorker } from "@electric-sql/pglite/worker";
// @ts-ignore arquivo .mjs sem tipos
import { chamar, criarCliente, pixSimulado } from "../../scripts/base.mjs";

const db = PGliteWorker.create(new Worker(new URL("./trabalhador.ts", import.meta.url), { type: "module" }));

export const rpc = async (funcao: string, args: Record<string, unknown>, uid: string | null) =>
  JSON.parse(JSON.stringify((await chamar(await db, funcao, args, uid)) ?? null));
export const pix = async (corpo: { codigo: string; simular?: boolean }) => JSON.parse(JSON.stringify(await pixSimulado(await db, corpo)));
export const cliente = async (email: string): Promise<string> => criarCliente(await db, email);
