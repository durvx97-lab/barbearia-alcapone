// Postgres em memória com as migrações do projeto. Só para testes neste computador.
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { preparar } from "./base.mjs";

export { chamar, criarCliente, EQUIPE } from "./base.mjs";
const PASTA = new URL("../supabase/migrations/", import.meta.url);

export async function criarBanco() {
  const db = new PGlite({ extensions: { btree_gist } });
  const nomes = (await readdir(PASTA)).filter(n => n.endsWith(".sql")).sort();
  await preparar(db, await Promise.all(nomes.map(n => readFile(new URL(n, PASTA), "utf8"))));
  return db;
}
