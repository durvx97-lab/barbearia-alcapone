import { before, test } from "node:test";
import assert from "node:assert/strict";
import { chamar, criarBanco, criarCliente, EQUIPE } from "./banco.mjs";
import { pixSimulado } from "./base.mjs";

let db, eduardo, felipinho;

// Próxima data (AAAA-MM-DD) com o dia da semana pedido, a pelo menos "semanas" semanas.
const proximo = (diaSemana, semanas) => {
  const d = new Date(new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }) + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + 7 * semanas + ((diaSemana - d.getUTCDay() + 7) % 7));
  return d.toISOString().slice(0, 10);
};
const as = (dia, hora) => `${dia}T${hora}:00-03:00`;
const livres = async (dia, servicos, prof) =>
  (await chamar(db, "horarios_livres", { p_dia: dia, p_servicos: servicos, ...(prof && { p_profissional: prof }) }))
    .map(l => l.inicio.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }));
// Sem uid, marca como um cliente validado, um por telefone. uid null = visitante sem validar.
const marcar = async (servicos, inicio, tel, prof, uid) => chamar(db, "agendar",
  { p_servicos: servicos, p_inicio: inicio, p_nome: "Cliente", p_telefone: tel, ...(prof && { p_profissional: prof }) },
  uid === undefined ? await criarCliente(db, `${tel.replace(/\D/g, "").slice(-11)}@teste.local`) : uid);

before(async () => {
  db = await criarBanco();
  [eduardo, felipinho] = (await chamar(db, "site_dados")).profissionais.map(p => p.id);
});

test("respeita o expediente e a duração", async () => {
  const seg = await livres(proximo(1, 1), ["corte"]);
  assert.equal(seg[0], "13:00");
  assert.equal(seg.at(-1), "19:00"); // 45 min não cabem às 19:30
  assert.deepEqual(await livres(proximo(0, 1), ["corte"]), []);
  assert.deepEqual(await livres(proximo(2, 1), []), []);
  assert.deepEqual(await livres(proximo(2, 20), ["corte"]), []); // longe demais
});

test("corte + barba vira combo; extras somam", async () => {
  const dia = proximo(2, 1);
  const a = await marcar(["corte", "barba", "pezinho"], as(dia, "09:00"), "(14) 90000-0001", eduardo);
  assert.equal(a.total, 7500);
  assert.deepEqual(a.itens.map(i => i.nome), ["Cabelo + barba", "Pezinho"]);
  const b = await marcar(["barba", "sobrancelha"], as(dia, "14:00"), "14900000001", eduardo);
  assert.equal(b.total, 3500);
});

test("mesmo horário: cabe um por profissional", async () => {
  const dia = proximo(3, 1), h = as(dia, "10:00");
  const a = await marcar(["corte"], h, "14900000002");
  const b = await marcar(["corte"], h, "14900000003");
  assert.notEqual(a.profissional, b.profissional);
  await assert.rejects(marcar(["corte"], h, "14900000004"), /não está mais livre/);
  const l = await livres(dia, ["corte"]);
  assert.ok(!l.includes("10:00") && !l.includes("10:30") && !l.includes("09:30") && l.includes("11:00"));
  await chamar(db, "cancelar_agendamento", { p_codigo: a.codigo });
  assert.ok((await livres(dia, ["corte"])).includes("10:00"));
  await assert.rejects(chamar(db, "cancelar_agendamento", { p_codigo: a.codigo }), /não pode mais/);
});

test("o próprio banco barra sobreposição", async () => {
  const insere = (de, ate) => db.query(
    `insert into public.agendamentos (profissional_id, nome, inicio, fim, total) values ($1, 'x', $2, $3, 0)`,
    [eduardo, de, ate]);
  const dia = proximo(5, 2);
  await insere(as(dia, "10:00"), as(dia, "11:00"));
  await insere(as(dia, "11:00"), as(dia, "11:30"));
  await assert.rejects(insere(as(dia, "10:45"), as(dia, "11:15")), /sem_sobreposicao/);
});

test("recusa dados errados e excesso por telefone", async () => {
  const dia = proximo(4, 2);
  await assert.rejects(marcar(["corte"], as(dia, "10:00"), "999"), /telefone com DDD/);
  await assert.rejects(marcar(["inventado"], as(dia, "10:00"), "14900000005"), /pelo menos um serviço/);
  await assert.rejects(marcar(["corte"], as(dia, "10:10"), "14900000005"), /não está mais livre/);
  await assert.rejects(marcar(["corte"], "2020-01-07T10:00:00-03:00", "14900000005"), /não está mais livre/);
  for (const h of ["10:00", "11:00", "12:00"]) await marcar(["corte"], as(dia, h), "14900000006");
  await assert.rejects(marcar(["corte"], as(dia, "13:00"), "+55 14 90000-0006"), /já tem 3 horários/);
});

test("só marca quem validou o e-mail; cada um vê só os seus", async () => {
  const dia = proximo(4, 3), h = as(dia, "10:00");
  await assert.rejects(marcar(["corte"], h, "14900000010", null, null), /permission denied/);
  const pendente = "00000000-0000-4000-8000-000000000008";
  await db.query("insert into auth.users values ($1, 'pendente@teste.local', null)", [pendente]);
  await assert.rejects(marcar(["corte"], h, "14900000010", null, pendente), /Confirme seu e-mail/);
  await assert.rejects(marcar(["corte"], h, "14900000010", null, "00000000-0000-4000-8000-000000000007"), /Confirme seu e-mail/);

  const ana = await criarCliente(db, "ana@teste.local"), bia = await criarCliente(db, "bia@teste.local");
  const a = await marcar(["corte"], h, "14900000011", eduardo, ana);
  await marcar(["corte"], as(dia, "12:00"), "14900000012", eduardo, ana);
  assert.deepEqual((await chamar(db, "meus_horarios", {}, ana)).map(x => x.codigo).at(-1), a.codigo);
  assert.equal((await chamar(db, "meus_horarios", {}, ana)).length, 2);
  assert.deepEqual(await chamar(db, "meus_horarios", {}, bia), []);
  await assert.rejects(chamar(db, "meus_horarios"), /permission denied/);

  // O limite vale por cliente, mesmo trocando o telefone.
  await marcar(["corte"], as(dia, "14:00"), "14900000013", eduardo, ana);
  await assert.rejects(marcar(["corte"], as(dia, "16:00"), "14900000014", eduardo, ana), /já tem 3 horários/);

  // A equipe marca sem e-mail e sem telefone.
  await marcar(["corte"], as(dia, "16:00"), "", eduardo, EQUIPE);
  assert.deepEqual(await chamar(db, "meus_horarios", {}, EQUIPE), []);
});

test("folga tira os horários", async () => {
  const dia = proximo(6, 2);
  const marcado = await marcar(["corte"], as(dia, "09:00"), "14900000007", eduardo);
  assert.ok(marcado.codigo);
  assert.equal(await chamar(db, "painel_bloquear", { p_dia: dia, p_profissional: eduardo }, EQUIPE), 1);
  assert.deepEqual(await livres(dia, ["corte"], eduardo), []);
  assert.ok((await livres(dia, ["corte"], felipinho)).length > 0);
  await chamar(db, "painel_bloquear", { p_dia: dia, p_de: "12:00", p_ate: "13:00" }, EQUIPE);
  assert.ok(!(await livres(dia, ["corte"])).includes("12:00"));
  const { bloqueios, agendamentos } = await chamar(db, "painel_dia", { p_dia: dia }, EQUIPE);
  assert.equal(bloqueios.length, 2);
  assert.equal(agendamentos[0].telefone, "14900000007");
});

test("visitante e conta comum não entram no painel nem nas tabelas", async () => {
  const dia = proximo(2, 1), estranho = "00000000-0000-4000-8000-000000000009";
  await assert.rejects(chamar(db, "painel_dia", { p_dia: dia }), /permission denied/);
  await assert.rejects(chamar(db, "painel_dia", { p_dia: dia }, estranho), /só para a equipe/);
  await assert.rejects(chamar(db, "painel_salvar_servico", { p_id: "corte", p_preco: 1, p_minutos: 5, p_ativo: true }, estranho), /só para a equipe/);
  await assert.rejects(chamar(db, "_livres", { p_dia: dia, p_minutos: 5, p_profissional: null }), /permission denied/);
  for (const papel of ["anon", "authenticated"])
    for (const t of ["agendamentos", "servicos", "equipe"])
      await assert.rejects(db.transaction(async tx => {
        await tx.exec(`set local role ${papel}`);
        await tx.query(`select * from public.${t}`);
      }), /permission denied/);
});

test("painel adiciona e remove serviços e produtos", async () => {
  const eq = (f, a) => chamar(db, f, a, EQUIPE), dia = proximo(3, 3);
  const novo = await eq("painel_criar_servico", { p_grupo: "Cabelo e barba", p_nome: " Luzes ", p_preco: 8000, p_minutos: 60 });
  assert.equal(novo.nome, "Luzes");
  assert.ok((await chamar(db, "site_dados")).servicos.some(s => s.id === novo.id));
  const a = await marcar([novo.id], as(dia, "09:00"), "14900000020");
  assert.equal(a.total, 8000);
  await assert.rejects(eq("painel_criar_servico", { p_grupo: "Cabelo e barba", p_nome: "luzes", p_preco: 1, p_minutos: 30 }), /Já existe/);
  await assert.rejects(eq("painel_criar_servico", { p_grupo: "Cabelo e barba", p_nome: "Curto", p_preco: 1, p_minutos: 1 }), /5 a 480/);

  // Remover não mexe em quem já marcou, e serviço de combo não sai sozinho.
  await eq("painel_remover_servico", { p_id: novo.id });
  assert.deepEqual((await chamar(db, "ver_agendamento", { p_codigo: a.codigo })).itens, [{ nome: "Luzes", preco: 8000 }]);
  await assert.rejects(marcar([novo.id], as(dia, "14:00"), "14900000021"), /pelo menos um serviço/);
  await assert.rejects(eq("painel_remover_servico", { p_id: "sobrancelha" }), /Cabelo \+ barba \+ sobrancelha, Cabelo \+ sobrancelha/);

  const cera = await eq("painel_criar_produto", { p_nome: "Cera", p_preco: 2500 });
  await eq("painel_salvar_produto", { p_id: cera.id, p_preco: 2790, p_ativo: true });
  const noSite = async () => (await chamar(db, "site_dados")).produtos.find(p => p.nome === "Cera");
  assert.equal((await noSite()).preco, 2790);
  await eq("painel_salvar_produto", { p_id: cera.id, p_preco: 2790, p_ativo: false });
  assert.equal(await noSite(), undefined);
  await eq("painel_remover_produto", { p_id: cera.id });
  assert.ok(!(await eq("painel_produtos")).some(p => p.nome === "Cera"));

  const estranho = "00000000-0000-4000-8000-000000000009";
  for (const [f, args] of [["painel_produtos", {}], ["painel_remover_produto", { p_id: 1 }], ["painel_remover_servico", { p_id: "corte" }],
    ["painel_criar_produto", { p_nome: "xx", p_preco: 1 }], ["painel_salvar_produto", { p_id: 1, p_preco: 1, p_ativo: true }],
    ["painel_criar_servico", { p_grupo: "gg", p_nome: "xx", p_preco: 1, p_minutos: 30 }]]) {
    await assert.rejects(chamar(db, f, args, estranho), /só para a equipe/);
    await assert.rejects(chamar(db, f, args), /permission denied/);
  }
});

test("foto do produto é opcional e conferida", async () => {
  const foto = "data:image/webp;base64,UklGRg==", por = (id, imagem, uid = EQUIPE) => chamar(db, "painel_foto_produto", { p_id: id, p_imagem: imagem }, uid);
  const { id } = (await chamar(db, "site_dados")).produtos[0];
  assert.deepEqual(await chamar(db, "produtos_fotos"), {});
  await por(id, foto);
  assert.deepEqual(await chamar(db, "produtos_fotos"), { [id]: foto });
  assert.equal((await chamar(db, "painel_produtos", {}, EQUIPE)).find(p => p.id === id).imagem, foto);
  for (const ruim of ["https://exemplo.test/a.png", "data:image/svg+xml;base64,PHN2Zz4=", "data:image/webp;base64,\"><script>", "data:image/webp;base64," + "A".repeat(300000)])
    await assert.rejects(por(id, ruim), /não serve/);
  await assert.rejects(por(id, foto, null), /permission denied/);
  await assert.rejects(por(id, foto, "00000000-0000-4000-8000-000000000009"), /só para a equipe/);
  await por(id, null);
  assert.deepEqual(await chamar(db, "produtos_fotos"), {});
});

test("estoque soma, tira, conta e avisa quando acaba", async () => {
  const mover = (tipo, q, uid = EQUIPE, alvo = id) => chamar(db, "painel_mover_estoque", { p_id: alvo, p_tipo: tipo, p_quantidade: q }, uid);
  const noSite = async () => (await chamar(db, "site_dados")).produtos[0];
  const { id, esgotado } = await noSite();
  assert.equal(esgotado, false); // sem controle vende normal
  await assert.rejects(mover("venda", 1), /Diga primeiro/);
  assert.equal(await mover("contagem", 5), 5);
  assert.equal(await mover("venda", 2), 3);
  assert.equal(await mover("entrada", 4), 7);
  await assert.rejects(mover("venda", 8), /Só tem 7/);
  for (const ruim of [0, -1, null, 10000]) await assert.rejects(mover("entrada", ruim), /Confira a quantidade/);
  for (const ruim of [-1, 10000]) await assert.rejects(mover("contagem", ruim), /entre 0 e 9999/);
  await assert.rejects(mover("entrada", 9999), /entre 0 e 9999/);
  await assert.rejects(mover("sumiu", 1), /desconhecida/);
  await assert.rejects(mover("entrada", 1, EQUIPE, 999999), /não existe mais/);
  assert.equal(await mover("venda", 7), 0);
  assert.equal((await noSite()).esgotado, true);
  assert.ok(!("estoque" in await noSite()));
  const e = await chamar(db, "painel_estoque", {}, EQUIPE);
  assert.equal(e.produtos.find(p => p.id === id).estoque, 0);
  assert.deepEqual(e.movimentos.map(m => [m.tipo, m.quantidade, m.saldo]), [["venda", -7, 0], ["entrada", 4, 7], ["venda", -2, 3], ["contagem", 5, 5]]);
  assert.equal(await mover("contagem", null), null);
  assert.equal((await noSite()).esgotado, false);
  for (const [uid, erro] of [[null, /permission denied/], ["00000000-0000-4000-8000-000000000009", /só para a equipe/]]) {
    await assert.rejects(mover("entrada", 1, uid), erro);
    await assert.rejects(chamar(db, "painel_estoque", {}, uid), erro);
  }
});

test("registro do dia e balanço fecham a conta", async () => {
  const eq = (f, args = {}) => chamar(db, f, args, EQUIPE);
  const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const dias = n => new Date(Date.parse(hoje) + n * 864e5).toISOString().slice(0, 10);
  const dia = dias(-10), outro = dias(-9);
  const registrar = (tipo, item, q, d = dia, quem = eduardo) => eq("painel_registrar", { p_tipo: tipo, p_item: item, p_quantidade: q, p_dia: d, p_profissional: quem });
  const balanco = async (de, ate, quem) => {
    const b = await eq("painel_balanco", { p_de: de, p_ate: ate });
    const itens = new Map(), dias = new Map();
    for (const l of b.linhas.filter(l => quem === undefined || l.profissional_id === quem)) {
      const i = itens.get(l.nome) ?? { tipo: l.tipo, nome: l.nome, quantidade: 0, total: 0 }, d = dias.get(l.dia) ?? { dia: l.dia, servicos: 0, produtos: 0 };
      i.quantidade += l.quantidade; i.total += l.total; d[l.tipo + "s"] += l.total;
      itens.set(l.nome, i); dias.set(l.dia, d);
    }
    return { itens: [...itens.values()].sort((a, b) => b.quantidade - a.quantidade), dias: [...dias.values()], pendentes: b.pendentes };
  };
  const gel = await eq("painel_criar_produto", { p_nome: "Gel de teste", p_preco: 2000 });
  const item = String(gel.id), estoque = async () => (await eq("painel_estoque")).produtos.find(p => p.id === gel.id).estoque;

  await registrar("produto", item, 2); // sem controle: vende e não mexe no estoque
  assert.equal(await estoque(), null);
  await eq("painel_mover_estoque", { p_id: gel.id, p_tipo: "contagem", p_quantidade: 5 });
  await registrar("produto", item, 3);
  assert.equal(await estoque(), 2);
  await assert.rejects(registrar("produto", item, 3), /Só tem 2/);
  await registrar("servico", "corte", 2);
  await registrar("servico", "barba", 1, outro, felipinho);
  await eq("painel_salvar_produto", { p_id: gel.id, p_preco: 9900, p_ativo: true }); // preço novo não muda o passado

  const { servicos } = await chamar(db, "site_dados"), preco = id => servicos.find(s => s.id === id).preco;
  const b = await balanco(dia, outro);
  assert.deepEqual(b.itens.map(i => [i.tipo, i.nome, i.quantidade, i.total]), [
    ["produto", "Gel de teste", 5, 10000], ["servico", servicos.find(s => s.id === "corte").nome, 2, 2 * preco("corte")],
    ["servico", servicos.find(s => s.id === "barba").nome, 1, preco("barba")]]);
  assert.deepEqual(b.dias, [{ dia, servicos: 2 * preco("corte"), produtos: 10000 }, { dia: outro, servicos: preco("barba"), produtos: 0 }]);
  assert.equal((await balanco(outro, outro)).itens.length, 1);
  const soma = async quem => (await balanco(dia, outro, quem)).itens.reduce((s, i) => s + i.total, 0);
  assert.deepEqual([await soma(eduardo), await soma(felipinho), await soma(null)], [10000 + 2 * preco("corte"), preco("barba"), 0]);
  await registrar("produto", item, 1, dias(-5), null); // produto pode ser da barbearia
  assert.equal((await balanco(dias(-5), dias(-5), null)).itens[0].quantidade, 1);
  await eq("painel_remover_venda", { p_id: (await eq("painel_vendas", { p_dia: dias(-5) })).registros[0].id });
  await assert.rejects(registrar("servico", "corte", 1, dia, null), /quem fez/);
  await assert.rejects(registrar("servico", "corte", 1, dia, EQUIPE), /profissional não existe/);

  const doDia = (await eq("painel_vendas", { p_dia: dia })).registros;
  assert.equal(doDia.length, 3);
  await eq("painel_remover_venda", { p_id: doDia.find(r => r.quantidade === 3).id }); // devolve ao estoque
  assert.equal(await estoque(), 5);
  await eq("painel_remover_venda", { p_id: doDia.find(r => r.tipo === "produto" && r.quantidade === 2).id }); // não tinha saído
  assert.equal(await estoque(), 5);
  await eq("painel_mover_estoque", { p_id: gel.id, p_tipo: "venda", p_quantidade: 1 }); // pela tela Estoque também entra
  assert.ok((await eq("painel_vendas", { p_dia: hoje })).registros.some(r => r.nome === "Gel de teste" && r.total === 9900));
  await eq("painel_remover_produto", { p_id: gel.id }); // produto apagado continua no balanço
  assert.ok((await balanco(hoje, hoje)).itens.some(i => i.nome === "Gel de teste"));

  // Horário da agenda: passado sem resposta fica pendente; concluído entra; desfeito sai.
  const { rows: [{ id }] } = await db.query(`with a as (insert into public.agendamentos (profissional_id, nome, inicio, fim, total)
    values ($1, 'Zé', $2::timestamptz, $2::timestamptz + interval '1 hour', 4000) returning id)
    insert into public.agendamento_itens select id, 'corte', 'Corte antigo', 4000, 45 from a returning agendamento_id as id`, [eduardo, as(dias(-20), "23:30")]);
  const mudar = s => eq("painel_status", { p_id: id, p_status: s }), d20 = () => balanco(dias(-20), dias(-20));
  assert.deepEqual([(await d20()).pendentes, (await d20()).itens.length], [[eduardo], 0]);
  assert.equal((await eq("painel_vendas", { p_dia: dias(-20) })).pendentes[0].nome, "Zé");
  await eq("painel_concluir", { p_id: id, p_profissional: eduardo });
  assert.deepEqual((await d20()).itens, [{ tipo: "servico", nome: "Corte antigo", quantidade: 1, total: 4000 }]);
  assert.equal((await balanco(dias(-19), dias(-19))).itens.length, 0); // 23:30 não vira o dia
  await mudar("faltou");
  assert.deepEqual([(await d20()).pendentes, (await d20()).itens.length], [[], 0]);

  for (const q of [0, -1, null, 10000]) await assert.rejects(registrar("servico", "corte", q), /Confira a quantidade/);
  await assert.rejects(registrar("servico", "nada", 1), /não existe mais/);
  await assert.rejects(registrar("servico", "corte", 1, dias(1)), /já passou/);
  await assert.rejects(balanco(hoje, dia), /Confira o período/);
  for (const [uid, erro] of [[null, /permission denied/], ["00000000-0000-4000-8000-000000000009", /só para a equipe/]])
    for (const [f, a] of [["painel_vendas", { p_dia: dia }], ["painel_balanco", { p_de: dia, p_ate: dia }], ["painel_remover_venda", { p_id: 1 }],
      ["painel_registrar", { p_tipo: "servico", p_item: "corte", p_quantidade: 1, p_dia: dia }]])
      await assert.rejects(chamar(db, f, a, uid), erro);
});

test("desconto e correção de venda", async () => {
  const eq = (f, args = {}) => chamar(db, f, args, EQUIPE);
  const gel = await eq("painel_criar_produto", { p_nome: "Gel com desconto", p_preco: 2000 });
  await eq("painel_mover_estoque", { p_id: gel.id, p_tipo: "contagem", p_quantidade: 10 });
  const dia = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  const registrar = (q, desconto, tipo = "produto", item = String(gel.id)) =>
    eq("painel_registrar", { p_tipo: tipo, p_item: item, p_quantidade: q, p_dia: dia, p_profissional: eduardo, p_desconto: desconto });
  const venda = async () => (await eq("painel_vendas", { p_dia: dia })).registros[0];
  const estoque = async () => (await eq("painel_estoque")).produtos.find(p => p.id === gel.id).estoque;
  const total = async () => (await eq("painel_balanco", { p_de: dia, p_ate: dia })).linhas.reduce((s, l) => s + l.total, 0);

  await registrar(2, 500);
  const { id, desconto, total: t } = await venda();
  assert.deepEqual([desconto, t, await total(), await estoque()], [500, 3500, 3500, 8]);
  for (const ruim of [4001, -1]) await assert.rejects(registrar(2, ruim), /não pode ser maior/);
  await assert.rejects(registrar(1, 100, "servico", "corte"), /só para produtos/);
  assert.equal(await estoque(), 8); // recusado não baixa

  const editar = (q, d, quem = felipinho) => eq("painel_editar_venda", { p_id: id, p_quantidade: q, p_desconto: d, p_profissional: quem });
  await editar(5, 1000);
  assert.deepEqual([(await venda()).total, (await venda()).profissional_id, await total(), await estoque()], [9000, felipinho, 9000, 5]);
  await editar(1, 2000, null); // de graça, sem profissional
  assert.deepEqual([(await venda()).total, (await venda()).profissional_id, await estoque()], [0, null, 9]);
  await assert.rejects(editar(11, 0), /Só tem mais 9/);
  await assert.rejects(editar(1, 2001), /não pode ser maior/);
  for (const q of [0, null, 10000]) await assert.rejects(editar(q, 0), /Confira a quantidade/);
  await eq("painel_remover_venda", { p_id: id });
  assert.equal(await estoque(), 10);
  await assert.rejects(editar(1, 0), /não existe mais/);
  await eq("painel_remover_produto", { p_id: gel.id });
});

test("cada nível só faz o que pode", async () => {
  const dono = (f, args = {}) => chamar(db, f, args, EQUIPE);
  const gerente = await criarCliente(db, "gerente@teste.local"), func = await criarCliente(db, "func@teste.local");
  const acesso = (email, nivel, quem = EQUIPE) => chamar(db, "painel_salvar_acesso", { p_email: email, p_nivel: nivel }, quem);
  await assert.rejects(chamar(db, "painel_vendas", { p_dia: "2026-01-01" }, func), /só para a equipe/); // conta sem acesso
  assert.equal(await chamar(db, "meu_nivel", {}, func), 0);
  await acesso("Gerente@teste.local ", 2);
  await acesso("func@teste.local", 1);
  assert.deepEqual([await dono("meu_nivel"), await chamar(db, "meu_nivel", {}, gerente), await chamar(db, "meu_nivel", {}, func)], [3, 2, 1]);

  const item = String((await dono("painel_produtos"))[0].id), dia = new Date(Date.now() - 40 * 864e5).toISOString().slice(0, 10);
  const venda = { p_tipo: "produto", p_item: item, p_quantidade: 1, p_dia: dia, p_profissional: eduardo };
  await chamar(db, "painel_registrar", venda, func);
  await assert.rejects(chamar(db, "painel_registrar", { ...venda, p_desconto: 100 }, func), /gerente ou dono/);
  await chamar(db, "painel_registrar", { ...venda, p_desconto: 100 }, gerente);
  const id = (await chamar(db, "painel_vendas", { p_dia: dia }, func)).registros[0].id;

  // função, argumentos, menor nível que passa
  const regras = [
    ["painel_editar_venda", { p_id: id, p_quantidade: 1, p_desconto: 0, p_profissional: eduardo }, 2],
    ["painel_balanco", { p_de: dia, p_ate: dia }, 2], ["painel_estoque", {}, 2],
    ["painel_mover_estoque", { p_id: 999999, p_tipo: "entrada", p_quantidade: 1 }, 2], ["painel_remover_venda", { p_id: id }, 2],
    ["painel_salvar_servico", { p_id: "nada", p_preco: 1, p_minutos: 30, p_ativo: true }, 3],
    ["painel_criar_servico", { p_grupo: "xx", p_nome: "x", p_preco: 1, p_minutos: 30 }, 3], ["painel_remover_servico", { p_id: "nada" }, 3],
    ["painel_criar_produto", { p_nome: "x", p_preco: 1 }, 3], ["painel_salvar_produto", { p_id: 999999, p_preco: 1, p_ativo: true }, 3],
    ["painel_remover_produto", { p_id: 999999 }, 3], ["painel_foto_produto", { p_id: 999999, p_imagem: null }, 3],
    ["painel_salvar_expediente", { p_dia: 0, p_abre: null, p_fecha: null }, 3],
    ["painel_equipe", {}, 3], ["painel_salvar_pix", { p_ativo: false, p_desconto: 0 }, 3],
    ["painel_pix_devolver", {}, 2], ["painel_pix_devolvido", { p_id: "00000000-0000-4000-8000-000000000099" }, 2], ["painel_salvar_acesso", { p_email: "nada@teste.local", p_nivel: 1 }, 3],
    ["painel_remover_acesso", { p_id: "00000000-0000-4000-8000-000000000099" }, 3],
  ];
  for (const [f, args, minimo] of regras) for (const [uid, nivel] of [[func, 1], [gerente, 2], [EQUIPE, 3]]) {
    const erro = await chamar(db, f, args, uid).then(() => "", e => e.message);
    assert.equal(/^Acesso só/.test(erro), nivel < minimo, `${f} no nível ${nivel}: ${erro}`);
    assert.doesNotMatch(erro, /permission denied/);
  }
  await dono("painel_remover_venda", { p_id: id });
  assert.equal(await chamar(db, "painel_dia", { p_dia: dia }, func).then(d => d.agendamentos.length), 0);

  // funcionário conclui, mas não desfaz
  const { rows: [a] } = await db.query(`insert into public.agendamentos (profissional_id, nome, inicio, fim, total)
    values ($1, 'Zé', $2::timestamptz, $2::timestamptz + interval '1 hour', 1) returning id`, [eduardo, as(dia, "10:00")]);
  const mudar = (s, uid) => chamar(db, "painel_status", { p_id: a.id, p_status: s }, uid);
  await mudar("faltou", func); await chamar(db, "painel_concluir", { p_id: a.id, p_profissional: eduardo }, func);
  await assert.rejects(chamar(db, "painel_concluir", { p_id: a.id, p_profissional: felipinho }, func), /gerente ou dono/);
  await chamar(db, "painel_concluir", { p_id: a.id, p_profissional: felipinho }, gerente);
  await assert.rejects(mudar("confirmado", func), /gerente ou dono/);
  await mudar("cancelado", gerente);

  // quem mexe na equipe
  await assert.rejects(acesso("ninguem@teste.local", 1), /Não existe conta/);
  await db.query("insert into auth.users values (gen_random_uuid(), 'semconfirmar@teste.local', null)");
  await assert.rejects(acesso("semconfirmar@teste.local", 1), /Não existe conta/);
  for (const n of [0, 4, null]) await assert.rejects(acesso("func@teste.local", n), /nível/);
  await assert.rejects(acesso("equipe@teste.local", 1), /pelo menos um dono/);
  await assert.rejects(dono("painel_remover_acesso", { p_id: EQUIPE }), /pelo menos um dono/);
  assert.deepEqual((await dono("painel_equipe")).map(e => [e.email, e.nivel, e.eu]),
    [["equipe@teste.local", 3, true], ["gerente@teste.local", 2, false], ["func@teste.local", 1, false]]);
  await dono("painel_remover_acesso", { p_id: func });
  await assert.rejects(chamar(db, "painel_registrar", venda, func), /só para a equipe/);
  await dono("painel_remover_acesso", { p_id: gerente });
  for (const f of ["meu_nivel", "painel_equipe"]) await assert.rejects(chamar(db, f), /permission denied/);
});

test("ninguém conclui sem dizer quem atendeu", async () => {
  const eq = (f, args = {}) => chamar(db, f, args, EQUIPE);
  const dia = proximo(3, 5); // depois volta 63 dias: de 22 a 28 dias atrás, que nenhum outro teste usa
  const marca = async (tel, prof, hora) => {
    await marcar(["corte"], as(dia, hora), tel, prof);
    return (await eq("painel_dia", { p_dia: dia })).agendamentos.find(a => a.telefone === tel.replace(/\D/g, ""));
  };
  const livre = await marca("(14) 97777-0001", undefined, "10:00"), escolheu = await marca("(14) 97777-0002", felipinho, "14:00");
  assert.deepEqual([livre.tanto_faz, escolheu.tanto_faz, livre.atendido_por], [true, false, null]);
  assert.ok(livre.profissional_id);

  await assert.rejects(eq("painel_status", { p_id: livre.id, p_status: "concluido" }), /Diga quem atendeu/);
  for (const ruim of [null, EQUIPE]) await assert.rejects(eq("painel_concluir", { p_id: livre.id, p_profissional: ruim }), /Diga quem atendeu/);
  await assert.rejects(eq("painel_concluir", { p_id: EQUIPE, p_profissional: eduardo }), /não existe mais/);

  // passou e ninguém disse: entra no aviso; com um toque sai do aviso e conta para quem fez
  const esquecidos = async () => (await eq("painel_esquecidos")).filter(e => [livre.id, escolheu.id].includes(e.id)).map(e => e.id);
  assert.deepEqual(await esquecidos(), []); // ainda não aconteceu
  await db.query("update public.agendamentos set inicio = inicio - interval '63 days', fim = fim - interval '63 days' where id = any($1)", [[livre.id, escolheu.id]]);
  assert.deepEqual(await esquecidos(), [livre.id, escolheu.id]);
  const outro = livre.profissional_id === eduardo ? felipinho : eduardo;
  await eq("painel_concluir", { p_id: livre.id, p_profissional: outro });
  await eq("painel_status", { p_id: escolheu.id, p_status: "faltou" });
  assert.deepEqual(await esquecidos(), []);
  const passado = new Date(Date.parse(dia) - 63 * 864e5).toISOString().slice(0, 10);
  const linhas = async () => (await eq("painel_balanco", { p_de: passado, p_ate: passado })).linhas.map(l => l.profissional_id);
  assert.deepEqual(await linhas(), [outro]);
  assert.equal((await eq("painel_vendas", { p_dia: passado })).registros[0].profissional_id, outro);
  await eq("painel_status", { p_id: livre.id, p_status: "confirmado" }); // desfazer volta a perguntar
  assert.deepEqual([await esquecidos(), await linhas()], [[livre.id], []]);
  for (const [f, a] of [["painel_esquecidos", {}], ["painel_concluir", { p_id: livre.id, p_profissional: eduardo }]]) {
    await assert.rejects(chamar(db, f, a), /permission denied/);
    await assert.rejects(chamar(db, f, a, "00000000-0000-4000-8000-000000000009"), /só para a equipe/);
  }
  await eq("painel_status", { p_id: livre.id, p_status: "cancelado" });
});

test("lembrete no WhatsApp sai uma vez, 1 hora antes, só para quem marcou pelo site", async () => {
  // Cofre e envio de mentira, com os mesmos nomes do Supabase.
  await db.exec(`create schema vault; create table vault.decrypted_secrets (name text primary key, decrypted_secret text);
    create schema net; create table net.enviados (id bigint generated always as identity primary key, url text, headers jsonb, body jsonb);
    create table net._http_response (id bigint, status_code int, content text, error_msg text);
    create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000)
      returns bigint language sql as 'insert into net.enviados (url, headers, body) values (url, headers, body) returning id';`);
  const segredo = (n, v) => db.query("insert into vault.decrypted_secrets values ($1, $2) on conflict (name) do update set decrypted_secret = $2", [n, v]);
  const enviados = async () => (await db.query("select * from net.enviados order by id")).rows;
  const rodar = async () => { await db.query("select public._lembrar()"); return enviados(); };
  const TEL = "14900000001";
  // minutos até o horário; criado há quantas horas
  const novo = async (min, { tel = TEL, site = true, status = "confirmado", horas = 5, quem = eduardo, nome = "Zé  da Silva" } = {}) =>
    (await db.query(`insert into public.agendamentos (profissional_id, nome, telefone, inicio, fim, total, status, pelo_site, criado_em)
      values ($1, $2, $3, now() + make_interval(mins => $4), now() + make_interval(mins => $4 + 5), 1, $5, $6, now() - make_interval(hours => $7)) returning id, inicio`,
      [quem, nome, tel, min, status, site, horas])).rows[0];
  const estado = async id => (await db.query("select estado, tentativas, erro from public.lembretes where agendamento_id = $1", [id])).rows[0];
  const responder = (pedido, codigo, texto = "{}") => db.query("insert into net._http_response values ($1, $2, $3, null)", [pedido, codigo, texto]);
  await db.query("update public.agendamentos set status = 'cancelado' where inicio between now() - interval '1 day' and now() + interval '1 day'");

  const certo = await novo(50), outroTel = await novo(40, { tel: "14900000002" });
  await novo(70);                                    // ainda falta mais de 1 hora
  await novo(30, { site: false });                   // marcado pela equipe
  await novo(20, { horas: 0 });                      // marcou em cima da hora
  await novo(35, { status: "cancelado" });
  await novo(-20);                                   // já passou
  assert.equal((await rodar()).length, 0);           // sem chaves, nada sai
  await segredo("whatsapp_token", "TOKEN"); await segredo("whatsapp_numero_id", "123");
  assert.equal((await rodar()).length, 0);           // sem dizer para quem, também não
  await segredo("whatsapp_para", "(14) 90000-0001"); // teste: só este telefone
  const [um, ...resto] = await rodar();
  assert.equal(resto.length, 0);
  assert.equal(um.url, "https://graph.facebook.com/v27.0/123/messages");
  assert.equal(um.headers.Authorization, "Bearer TOKEN");
  const hora = certo.inicio.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
  assert.deepEqual([um.body.to, um.body.template.name, um.body.template.language.code, um.body.template.components[0].parameters.map(p => p.text)],
    ["55" + TEL, "lembrete_horario", "pt_BR", ["Zé", hora, "Eduardo"]]);
  assert.equal((await rodar()).length, 1);           // não repete
  assert.equal((await estado(certo.id)).estado, "enviando");
  await responder(um.id, 200); await rodar();
  assert.equal((await estado(certo.id)).estado, "enviado");

  await segredo("whatsapp_para", "todos");
  const dois = (await rodar()).at(-1);
  assert.equal(dois.body.to, "5514900000002");
  await responder(dois.id, 503, "fora do ar");       // tenta de novo, no máximo 3 vezes
  const tres = (await rodar()).at(-1);
  assert.deepEqual([tres.id, (await estado(outroTel.id)).tentativas], [dois.id + 1, 2]);
  await responder(tres.id, 500); const quatro = (await rodar()).at(-1);
  await responder(quatro.id, 500);
  assert.equal((await rodar()).length, 4);
  assert.deepEqual([(await estado(outroTel.id)).estado, (await estado(outroTel.id)).tentativas], ["falhou", 3]);

  const recusado = await novo(55, { quem: felipinho }); // erro que não adianta repetir
  await responder((await rodar()).at(-1).id, 400, "modelo não existe");
  assert.equal((await rodar()).length, 5);
  assert.match((await estado(recusado.id)).erro, /^400: modelo/);
  const mudo = await novo(45, { quem: felipinho });     // sem resposta: pode ter chegado, não repete
  await rodar(); await db.query("update public.lembretes set quando = now() - interval '6 minutes' where agendamento_id = $1", [mudo.id]);
  assert.equal((await rodar()).length, 6);
  assert.equal((await estado(mudo.id)).estado, "falhou");

  await assert.rejects(db.query("select public._testar_lembrete()"), /telefone com DDD/); // teste nunca vai para todos
  await segredo("whatsapp_para", TEL); await db.query("select public._testar_lembrete()");
  assert.equal((await enviados()).at(-1).body.to, "55" + TEL);

  // site x equipe, e o painel vê o estado
  const dia = proximo(5, 5);
  await marcar(["corte"], as(dia, "10:00"), "(14) 97777-0011", eduardo);
  await marcar(["corte"], as(dia, "14:00"), "(14) 97777-0012", eduardo, EQUIPE);
  const { rows } = await db.query("select pelo_site from public.agendamentos where telefone in ('14977770011', '14977770012') order by inicio");
  assert.deepEqual(rows.map(l => l.pelo_site), [true, false]);
  const noDia = (await chamar(db, "painel_dia", { p_dia: new Date(certo.inicio).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }) }, EQUIPE)).agendamentos;
  assert.equal(noDia.find(a => a.id === certo.id).lembrete, "enviado");
  for (const uid of [null, EQUIPE]) for (const f of ["_lembrar", "_testar_lembrete"]) await assert.rejects(chamar(db, f, {}, uid), /permission denied/);
  await db.query("update public.agendamentos set status = 'cancelado' where telefone like '149000000%' or telefone like '1497777001%'");
});

test("Pix antecipado é opcional, dá desconto e volta se cancelar", async () => {
  const eq = (f, args = {}) => chamar(db, f, args, EQUIPE);
  const dia = proximo(5, 6), ver = c => chamar(db, "ver_agendamento", { p_codigo: c });
  const marca = (hora, n, servicos = ["corte"]) => marcar(servicos, as(dia, hora), `(14) 96666-000${n}`, eduardo);
  const pagar = codigo => pixSimulado(db, { codigo, simular: true });
  const noDia = async c => (await eq("painel_dia", { p_dia: dia })).agendamentos.find(x => x.inicio.getTime?.() === c.inicio || new Date(x.inicio).getTime() === new Date(c.inicio).getTime());

  const a = await marca("10:00", 1, ["corte", "sobrancelha"]);
  assert.equal(a.pix, null);                                       // começa desligado
  assert.match((await pagar(a.codigo)).erro, /desligado/);
  for (const d of [-1, 51, null]) await assert.rejects(eq("painel_salvar_pix", { p_ativo: true, p_desconto: d }), /0 a 50%/);
  await eq("painel_salvar_pix", { p_ativo: true, p_desconto: 15 });
  assert.deepEqual((await chamar(db, "site_dados")).pix, { ativo: true, desconto: 15 });

  const desconto = Math.round(a.total * 0.15), valor = a.total - desconto;
  assert.deepEqual((await ver(a.codigo)).pix, { estado: "oferta", valor, desconto: 15 });
  assert.equal((await ver(a.codigo)).status, "confirmado");        // não pagar não muda nada
  const um = await pixSimulado(db, { codigo: a.codigo }), dois = await pixSimulado(db, { codigo: a.codigo });
  assert.deepEqual([um.valor, dois.copia], [valor, um.copia]);     // a mesma cobrança
  assert.equal((await ver(a.codigo)).pix.estado, "oferta");
  await pagar(a.codigo);
  assert.deepEqual((await ver(a.codigo)).pix, { estado: "pago", valor });
  assert.match((await pagar(a.codigo)).erro, /já está pago/);
  await db.query("select public._pix_pago(provedor) from public.pagamentos where copia = $1", [um.copia]); // aviso repetido
  assert.equal((await noDia(a)).pago, valor);

  // o desconto repartido fecha com o que entrou, nas vendas e no balanço
  await eq("painel_concluir", { p_id: (await noDia(a)).id, p_profissional: eduardo });
  const vendas = async () => (await eq("painel_vendas", { p_dia: dia })).registros;
  assert.equal((await vendas()).reduce((s, r) => s + r.total, 0), valor);
  assert.equal((await vendas()).reduce((s, r) => s + r.desconto, 0), desconto);
  assert.equal((await eq("painel_balanco", { p_de: dia, p_ate: dia })).linhas.reduce((s, l) => s + l.total, 0), valor);

  // cancelou: entra na lista de devolver; desfez: volta a valer
  const b = await marca("14:00", 2);
  const outra = await pixSimulado(db, { codigo: b.codigo });
  await pagar(b.codigo);
  const c = await chamar(db, "cancelar_agendamento", { p_codigo: b.codigo });
  assert.equal(c.pix.estado, "devolver");
  const devolver = () => eq("painel_pix_devolver");
  assert.deepEqual((await devolver()).map(d => [d.valor, d.cancelado]), [[outra.valor, true]]);
  const idB = (await noDia(b)).id;
  await eq("painel_status", { p_id: idB, p_status: "confirmado" });
  assert.deepEqual([(await devolver()).length, (await ver(b.codigo)).pix.estado], [0, "pago"]);
  await eq("painel_status", { p_id: idB, p_status: "cancelado" });
  const [d] = await devolver();
  await eq("painel_pix_devolvido", { p_id: d.id });
  await assert.rejects(eq("painel_pix_devolvido", { p_id: d.id }), /já foi resolvida/);
  assert.equal((await ver(b.codigo)).pix.estado, "devolvido");
  const { rows: [{ soma }] } = await db.query("select sum(desconto)::int as soma from public.agendamento_itens where agendamento_id = $1", [idB]);
  assert.equal(soma, 0);

  // pagou depois de cancelar, e pagou duas cobranças
  const e = await marca("16:00", 3), tarde = await pixSimulado(db, { codigo: e.codigo });
  await chamar(db, "cancelar_agendamento", { p_codigo: e.codigo });
  assert.match((await pagar(e.codigo)).erro, /não pode mais ser pago/);
  const pago = copia => db.query("select public._pix_pago(provedor) from public.pagamentos where copia = $1", [copia]);
  await pago(tarde.copia);
  assert.equal((await devolver()).length, 1);
  const f = await marca("17:30", 4), x = await pixSimulado(db, { codigo: f.codigo });
  await db.query("update public.pagamentos set vence = now() where copia = $1", [x.copia]);
  const y = await pixSimulado(db, { codigo: f.codigo });
  assert.notEqual(x.copia, y.copia);                                // vencida: gera outra
  await pago(x.copia); await pago(y.copia);
  assert.deepEqual((await devolver()).map(d => d.cancelado), [true, false]);
  await assert.rejects(pago2(), /desconhecida/);
  async function pago2() { await db.query("select public._pix_pago('nada')"); }

  for (const uid of [null, EQUIPE]) for (const [fn, args] of [["_pix_abrir", { p_codigo: a.codigo }], ["_pix_pago", { p_provedor: "x" }], ["_pix_guardar", { p_id: d.id, p_provedor: "x", p_copia: "x" }]])
    await assert.rejects(chamar(db, fn, args, uid), /permission denied/);
  await db.query("update public.agendamentos set status = 'cancelado' where telefone like '1496666000%'");
  await eq("painel_salvar_pix", { p_ativo: false, p_desconto: 0 });
});

test("painel muda preço e expediente; o passado não muda", async () => {
  const dia = proximo(2, 3);
  const a = await marcar(["bigode"], as(dia, "09:00"), "14900000008");
  await chamar(db, "painel_salvar_servico", { p_id: "bigode", p_preco: 1200, p_minutos: 15, p_ativo: true }, EQUIPE);
  assert.equal((await chamar(db, "ver_agendamento", { p_codigo: a.codigo })).total, 1000);
  assert.equal((await marcar(["bigode"], as(dia, "10:00"), "14900000008")).total, 1200);
  await chamar(db, "painel_salvar_expediente", { p_dia: 2, p_abre: "10:00", p_fecha: "12:00" }, EQUIPE);
  assert.equal((await livres(proximo(2, 4), ["corte"]))[0], "10:00");
  await assert.rejects(chamar(db, "painel_salvar_expediente", { p_dia: 2, p_abre: "10:00" }, EQUIPE), /Confira/);
});
