// Banco de mentira: o que o Supabase já traz pronto e como ele chama as funções.
// Usado pelos testes (Node) e pela demonstração (navegador).

export const EQUIPE = "00000000-0000-4000-8000-000000000001";

export async function preparar(db, migracoes) {
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth; grant usage on schema auth to anon, authenticated;
    create table auth.users (id uuid primary key, email text unique, email_confirmed_at timestamptz);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
  `);
  for (const sql of migracoes) await db.exec(sql);
  await db.query("insert into auth.users values ($1, 'equipe@teste.local', now())", [EQUIPE]);
  await db.query("insert into public.equipe values ($1)", [EQUIPE]);
}

// Fotos e quantidades de exemplo. "fotos" é { nome-do-arquivo: imagem em data URI }.
const PRODUTOS = {
  "pomada-caramelo": ["Pomada caramelo", 12, 2], "pomada-efeito-seco": ["Pomada efeito seco", 4, 1],
  "pomada-matte": ["Pomada matte", 8, 1], "shampoo-arsenal-da-barba": ["Shampoo Arsenal da Barba", 5, 5],
};
export async function exemplos(db, fotos) {
  await db.query("select set_config('request.uid', $1, true)", [EQUIPE]);
  for (const [arquivo, [nome, tinha, vendeu]] of Object.entries(PRODUTOS)) {
    const { rows: [{ id }] } = await db.query("select id from public.produtos where nome = $1", [nome]);
    await db.query("select public.painel_foto_produto($1, $2)", [id, fotos[arquivo]]);
    await db.query("select public.painel_mover_estoque($1, 'contagem', $2)", [id, tinha]);
    await db.query("select public.painel_mover_estoque($1, 'venda', $2)", [id, vendeu]);
  }
}

// Devolve o id da pessoa com esse e-mail já validado, criando se for a primeira vez.
export async function criarCliente(db, email) {
  const { rows } = await db.query(
    `insert into auth.users values (gen_random_uuid(), $1, now())
     on conflict (email) do update set email_confirmed_at = now() returning id`, [email]);
  return rows[0].id;
}

// Chama uma função como o Supabase chama: com o papel do visitante ou da pessoa logada.
export function chamar(db, funcao, args = {}, uid = null) {
  if (!/^[a-z_]+$/.test(funcao)) throw new Error("função inválida");
  const nomes = Object.keys(args);
  if (nomes.some(n => !/^p_[a-z]+$/.test(n))) throw new Error("parâmetro inválido");
  const lista = nomes.map((n, i) => `${n} => $${i + 1}`).join(", ");
  return db.transaction(async tx => {
    await tx.exec(`set local role ${uid ? "authenticated" : "anon"}`);
    await tx.query("select set_config('request.uid', $1, true)", [uid ?? ""]);
    const { rows } = await tx.query(`select * from public.${funcao}(${lista})`, Object.values(args));
    const colunas = Object.keys(rows[0] ?? {});
    const unico = colunas.length === 1 && colunas[0] === funcao;
    return unico ? rows[0][funcao] : rows;
  });
}
