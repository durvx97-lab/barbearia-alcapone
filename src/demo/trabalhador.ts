// Um banco só para todas as abas abertas. Fica guardado neste navegador.
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { worker } from "@electric-sql/pglite/worker";
// @ts-ignore arquivo .mjs sem tipos
import { exemplos, preparar } from "../../scripts/base.mjs";

const migracoes = import.meta.glob("../../supabase/migrations/*.sql", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

// Desenhos só para apresentar; o dono troca pelas fotos dele no painel.
const fotos = Object.fromEntries(Object.entries(import.meta.glob("./fotos/*.jpg", { query: "?inline", import: "default", eager: true }) as Record<string, string>)
  .map(([k, v]) => [k.split("/").pop()!.replace(".jpg", ""), v]));

// Clientes inventados, para a agenda não abrir vazia. Sem telefone de propósito.
const EXEMPLOS = [
  ["09:00", 0, "Rafael Lima", ["corte"]], ["10:00", 1, "Bruno Alves", ["cb"]],
  ["13:30", 0, "Diego Martins", ["cb"]], ["14:00", 1, "Lucas Prado", ["corte"]],
  ["15:30", 0, "Mateus Rocha", ["barba", "sobrancelha"]], ["16:00", 1, "Caio Nunes", ["corte", "pezinho"]],
  ["18:00", 0, "Vitor Souza", ["corte"]], ["18:30", 1, "Igor Campos", ["cbs"]],
] as const;

async function semear(db: PGlite) {
  // Hoje e os próximos dias abertos que ainda não têm ninguém.
  const { rows } = await db.query<{ dia: string }>(`
    select to_char(d, 'YYYY-MM-DD') as dia
    from generate_series((now() at time zone 'America/Sao_Paulo')::date, (now() at time zone 'America/Sao_Paulo')::date + 3, interval '1 day') d
    join public.expediente e on e.dia = extract(dow from d) and e.abre is not null
    where not exists (select 1 from public.agendamentos a where (a.inicio at time zone 'America/Sao_Paulo')::date = d::date)
    order by d`);
  for (const [n, { dia }] of rows.entries())
    for (const [hora, prof, nome, servicos] of EXEMPLOS.filter((_, i) => n === 0 || ((i >> 1) + n) % 2)) {
      await db.query(`
        with r as (select * from public._resolver($1::text[])),
        t as (select $2::timestamptz as inicio, $2::timestamptz + make_interval(mins => (select sum(minutos)::int from r)) as fim),
        a as (
          insert into public.agendamentos (profissional_id, nome, inicio, fim, total, status)
          select p.id, $3, t.inicio, t.fim, (select sum(preco) from r), case when t.fim < now() then 'concluido' else 'confirmado' end
          from t, public.expediente e, (select id from public.profissionais order by ordem offset $4 limit 1) p
          where e.dia = extract(dow from $5::date) and ($5::date + e.abre) at time zone 'America/Sao_Paulo' <= t.inicio
          returning id)
        insert into public.agendamento_itens (agendamento_id, servico_id, nome, preco, minutos)
        select a.id, r.id, r.nome, r.preco, r.minutos from a, r`,
        [servicos, `${dia}T${hora}:00-03:00`, nome, prof, dia]).catch(() => {}); // expediente ou serviço mudado: pula
    }
}

worker({
  async init() {
    // Banco mudou (migração nova): o nome muda junto e a demonstração recomeça.
    const db = await PGlite.create({ dataDir: `idb://alcapone-demo-c${Object.keys(migracoes).length}`, extensions: { btree_gist } });
    const { rows } = await db.query<{ ok: boolean }>("select to_regclass('public.equipe') is not null as ok");
    if (!rows[0].ok) await db.transaction(async tx => {
      await preparar(tx, Object.keys(migracoes).sort().map(k => migracoes[k]));
      await exemplos(tx, fotos);
    });
    await semear(db);
    return db;
  },
});
