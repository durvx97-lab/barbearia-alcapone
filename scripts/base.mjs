// Banco de mentira: o que o Supabase já traz pronto e como ele chama as funções.
// Usado pelos testes (Node) e pela demonstração (navegador).

export const EQUIPE = "00000000-0000-4000-8000-000000000001";

export async function preparar(db, migracoes) {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; grant usage on schema auth to anon, authenticated;
    create table auth.users (id uuid primary key, email text unique, email_confirmed_at timestamptz);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
  `);
  for (const sql of migracoes) await db.exec(sql);
  await db.query("insert into auth.users values ($1, 'equipe@teste.local', now())", [EQUIPE]);
  await db.query("insert into public.equipe (user_id, nivel) values ($1, 3)", [EQUIPE]);
}

// Fotos e quantidades de exemplo. "fotos" é { nome-do-arquivo: imagem em data URI }.
const PRODUTOS = {
  "pomada-caramelo": ["Pomada caramelo", 12, 2], "pomada-efeito-seco": ["Pomada efeito seco", 4, 1],
  "pomada-matte": ["Pomada matte", 8, 1], "shampoo-arsenal-da-barba": ["Shampoo Arsenal da Barba", 5, 5],
};
export const CONTAS = {
  "equipe@teste.local": EQUIPE,
  "gerente@teste.local": "00000000-0000-4000-8000-000000000002",
  "funcionario@teste.local": "00000000-0000-4000-8000-000000000003",
};
export async function exemplos(db, fotos) {
  for (const [email, nivel] of [["gerente@teste.local", 2], ["funcionario@teste.local", 1]]) {
    await db.query("insert into auth.users values ($1, $2, now())", [CONTAS[email], email]);
    await db.query("insert into public.equipe (user_id, nivel) values ($1, $2)", [CONTAS[email], nivel]);
  }
  await db.query("select set_config('request.uid', $1, true)", [EQUIPE]);
  for (const [arquivo, [nome, tinha, vendeu]] of Object.entries(PRODUTOS)) {
    const { rows: [{ id }] } = await db.query("select id from public.produtos where nome = $1", [nome]);
    await db.query("select public.painel_foto_produto($1, $2)", [id, fotos[arquivo]]);
    await db.query("select public.painel_mover_estoque($1, 'contagem', $2)", [id, tinha]);
    await db.query("select public.painel_mover_estoque($1, 'venda', $2)", [id, vendeu]);
  }
  // Movimento inventado dos últimos 75 dias, sempre igual, para o balanço ter o que mostrar.
  let n = 7;
  const sorte = () => (n = (n * 16807) % 2147483647) / 2147483647;
  const pesos = { corte: 6, cb: 4, barba: 2, cbs: 1.5, pezinho: 2, sobrancelha: 1 };
  const { rows: servicos } = await db.query("select id, nome, preco, null::bigint as produto from public.servicos where ativo order by ordem");
  const { rows: produtos } = await db.query("select id::text as id, nome, preco, id as produto from public.produtos order by ordem");
  const { rows: dias } = await db.query(`
    select to_char(h - i, 'YYYY-MM-DD') as dia, i, to_char(e.abre, 'HH24:MI') as abre
    from (select (now() at time zone 'America/Sao_Paulo')::date as h) x, generate_series(1, 75) i
    join public.expediente e on e.abre is not null where e.dia = extract(dow from h - i) order by i desc`);
  const { rows: [um, dois] } = await db.query("select id from public.profissionais order by ordem");
  await db.query("update public.pix_config set ativo = true, desconto = 10");
  // Dois clientes do último dia aberto que ninguém disse quem atendeu, para mostrar o aviso.
  const ultimo = dias.at(-1).dia;
  for (const [hora, prof, nome, tanto, servico] of [["15:00", um.id, "Pedro Ramos", true, "corte"], ["16:00", dois.id, "André Dias", false, "cb"]])
    await db.query(`with s as (select * from public.servicos where id = $6),
      a as (insert into public.agendamentos (profissional_id, tanto_faz, nome, inicio, fim, total)
        select $1, $2, $3, ($4::date + $5::time) at time zone 'America/Sao_Paulo', ($4::date + $5::time) at time zone 'America/Sao_Paulo' + make_interval(mins => s.minutos), s.preco from s returning id)
      insert into public.agendamento_itens (agendamento_id, servico_id, nome, preco, minutos) select a.id, s.id, s.nome, s.preco, s.minutos from a, s`,
      [prof, tanto, nome, ultimo, hora, servico]);
  await db.query("insert into public.lembretes (agendamento_id, pedido, estado) select id, 0, 'enviado' from public.agendamentos where nome in ('Pedro Ramos', 'André Dias')");
  const sortear = (lista, peso) => {
    let r = sorte() * lista.reduce((s, x) => s + peso(x), 0);
    return lista.find(x => (r -= peso(x)) < 0) ?? lista[0];
  };
  const vendas = [];
  for (const { dia, i, abre } of dias) {
    const anotar = (tipo, x, k, quem) => vendas.push({ tipo, quem, produto: x.produto, nome: x.nome, preco: x.preco, quando: new Date(Date.parse(`${dia}T${abre}:00-03:00`) + k * 50 * 6e4) });
    const clientes = Math.round(5 + sorte() * 5 + (75 - i) / 25); // vem crescendo aos poucos
    for (let k = 0; k < clientes; k++) {
      const quem = sorte() < 0.56 ? um.id : dois.id;
      anotar("servico", sortear(servicos, s => pesos[s.id] ?? 0.25), k, quem);
      if (sorte() < 0.18) anotar("produto", sortear(produtos, p => [5, 3, 2, 2][produtos.indexOf(p)] ?? 1), k, quem);
    }
  }
  await db.query(`insert into public.vendas (tipo, produto_id, nome, quantidade, preco, quando, profissional_id)
    select tipo, produto, nome, 1, preco, quando, quem from jsonb_to_recordset($1::jsonb) as v(tipo text, produto bigint, nome text, preco int, quando timestamptz, quem uuid)`, [JSON.stringify(vendas)]);
}

// Devolve o id da pessoa com esse e-mail já validado, criando se for a primeira vez.
export async function criarCliente(db, email) {
  const { rows } = await db.query(
    `insert into auth.users values (gen_random_uuid(), $1, now())
     on conflict (email) do update set email_confirmed_at = now() returning id`, [email]);
  return rows[0].id;
}

// Faz o papel da função "pix" do servidor, sem provedor nenhum: a cobrança é de mentira.
export async function pixSimulado(db, { codigo, simular }) {
  try {
    const { rows: [{ c }] } = await db.query("select public._pix_abrir($1) as c", [codigo]);
    if (!c.copia) {
      c.copia = `DEMONSTRACAO-NAO-PAGUE-${c.id}`;
      await db.query("select public._pix_guardar($1, $2, $3)", [c.id, `simulado-${c.id}`, c.copia]);
    }
    if (simular) await db.query("select public._pix_pago((select provedor from public.pagamentos where id = $1))", [c.id]);
    return { valor: c.valor, copia: c.copia, vence: c.vence };
  } catch (e) { return { erro: e.message }; }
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
