import { useEffect, useState } from "react";
import { api, type Balanco as Dados, type ItemBalanco, type TipoVenda } from "./api";
import { diaMes, hoje, NOMES, reais, semana, somar } from "./util";
import { Navegar, nomeDia, Numero } from "./Vendas";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FieldError } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

type Modo = "dia" | "semana" | "mes";
const MODOS: [Modo, string][] = [["dia", "Dia"], ["semana", "Semana"], ["mes", "Mês"]];
const ANTES: Record<Modo, string> = { dia: "No dia anterior", semana: "Na semana anterior", mes: "No mês anterior" };

// A semana vai de segunda a domingo.
function periodo(modo: Modo, dia: string): [string, string] {
  if (modo === "dia") return [dia, dia];
  if (modo === "semana") { const de = somar(dia, -((semana(dia) + 6) % 7)); return [de, somar(de, 6)]; }
  const de = dia.slice(0, 8) + "01";
  return [de, somar(somar(de, 31).slice(0, 8) + "01", -1)];
}
const nomePeriodo = (modo: Modo, de: string, ate: string) => modo === "dia" ? nomeDia(de) : modo === "semana" ? `${diaMes(de)} a ${diaMes(ate)}`
  : new Date(de + "T12:00:00Z").toLocaleDateString("pt-BR", { timeZone: "UTC", month: "long", year: "numeric" }).replace(/^./, l => l.toUpperCase());
const menor = (a: string, b: string) => a < b ? a : b;

const soma = (d: Dados, t: TipoVenda) => d.itens.filter(i => i.tipo === t).reduce((s, i) => s + i.total, 0);

export function Balanco({ verDia }: { verDia: (dia: string) => void }) {
  const [modo, setModo] = useState<Modo>("dia");
  const [dia, setDia] = useState(hoje());
  const [dados, setDados] = useState<{ agora: Dados; antes: Dados } | null>(null);
  const [erro, setErro] = useState("");

  const [de, ate] = periodo(modo, dia);
  const [deAntes, fimAntes] = periodo(modo, somar(de, -1));
  // Semana ou mês ainda em andamento: compara só com a mesma quantidade de dias do anterior.
  const andamento = modo !== "dia" && ate >= hoje() && de <= hoje();
  const passou = Math.round((Date.parse(hoje()) - Date.parse(de)) / 864e5);
  const ateAntes = andamento ? menor(somar(deAntes, passou), fimAntes) : fimAntes;

  useEffect(() => {
    let vale = true;
    setDados(null); setErro("");
    Promise.all([api.balanco(de, ate), api.balanco(deAntes, ateAntes)]).then(
      ([agora, antes]) => { if (vale) setDados({ agora, antes }); }, e => { if (vale) setErro((e as Error).message); });
    return () => { vale = false; };
  }, [de, ate, deAntes, ateAntes]);

  const quando = ANTES[modo] + (andamento ? `, até ${diaMes(ateAntes)}` : "");
  const nota = (t: TipoVenda | null) => {
    const de = (d: Dados) => t ? soma(d, t) : soma(d, "servico") + soma(d, "produto");
    const a = de(dados!.antes), n = de(dados!.agora);
    const pct = a && modo !== "dia" ? Math.round((n - a) / a * 100) : null;
    return `${quando}: ${reais(a)}${pct === null ? "" : ` (${pct > 0 ? "+" : pct < 0 ? "−" : ""}${Math.abs(pct)}%)`}`;
  };
  const pendentes = dados?.agora.pendentes ?? 0;

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <Tabs value={modo} onValueChange={m => { setModo(m as Modo); setDia(hoje()); }} className="max-sm:w-full">
          <TabsList className="h-auto! max-sm:w-full">{MODOS.map(([v, t]) => <TabsTrigger key={v} value={v} className="min-h-10 px-4">{t}</TabsTrigger>)}</TabsList>
        </Tabs>
        <Navegar texto={nomePeriodo(modo, de, ate)} voltar={() => setDia(somar(de, -1))} avancar={ate < hoje() ? () => setDia(somar(ate, 1)) : undefined} />
      </div>
      {erro && <FieldError>{erro}</FieldError>}
      {!dados ? !erro && <Skeleton className="h-96 w-full" /> : <>
        {pendentes > 0 && <Alert><AlertDescription className="flex flex-wrap items-center gap-3">
          <span className="flex-1">{pendentes === 1 ? "1 horário já passou e não foi concluído. Ele ainda não entra" : `${pendentes} horários já passaram e não foram concluídos. Eles ainda não entram`} nesta conta.</span>
          {modo === "dia" && <Button variant="outline" className="h-10" onClick={() => verDia(de)}>Resolver</Button>}
        </AlertDescription></Alert>}
        <div className="grid gap-4 md:grid-cols-3">
          <Numero titulo="Total" valor={reais(soma(dados.agora, "servico") + soma(dados.agora, "produto"))} nota={nota(null)} />
          <Numero titulo="Serviços" valor={reais(soma(dados.agora, "servico"))} nota={nota("servico")} />
          <Numero titulo="Produtos" valor={reais(soma(dados.agora, "produto"))} nota={nota("produto")} />
        </div>
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <Pizza titulo="Serviços que mais saem" vazio="Nenhum serviço neste período." tipo="servico" {...dados} />
          <Pizza titulo="Produtos que mais vendem" vazio="Nenhum produto vendido neste período." tipo="produto" {...dados} />
        </div>
        {modo !== "dia" && <PorDia modo={modo} de={de} ate={ate} dados={dados.agora} verDia={verDia} />}
      </>}
    </div>
  );
}

// Cores conferidas para fundo escuro e daltonismo, nesta ordem. O resto fica cinza, em "Outros".
const CORES = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b"];
const CINZA = "#8a8a8a";

// Cada item guarda a sua cor ao trocar de período, para dar para comparar os gráficos.
const guardadas = new Map<string, number>();
function darCores(itens: ItemBalanco[]) {
  const usadas = new Map<number, ItemBalanco>();
  const chave = (i: ItemBalanco) => `${i.tipo} ${i.nome}`;
  const novos = itens.filter(i => {
    const c = guardadas.get(chave(i));
    if (c === undefined || usadas.has(c)) return true;
    usadas.set(c, i);
    return false;
  });
  for (const i of novos) {
    const c = CORES.findIndex((_, n) => !usadas.has(n));
    usadas.set(c, i);
    guardadas.set(chave(i), c);
  }
  return [...usadas].sort((a, b) => a[0] - b[0]); // vizinhos sempre com cores fáceis de separar
}

function Pizza({ titulo, vazio, tipo, agora, antes }: { titulo: string; vazio: string; tipo: TipoVenda; agora: Dados; antes: Dados }) {
  const itens = agora.itens.filter(i => i.tipo === tipo); // já vem do que mais sai para o que menos sai
  const total = itens.reduce((s, i) => s + i.quantidade, 0);
  const cinco = itens.slice(0, CORES.length), outros = itens.slice(CORES.length);
  const cores = darCores(cinco);
  const cor = (i: ItemBalanco) => CORES[cores.find(c => c[1] === i)?.[0] ?? -1] ?? CINZA;
  const fatias = [...cores.map(([, i]) => ({ nome: i.nome, n: i.quantidade, cor: cor(i) })),
    ...(outros.length ? [{ nome: "Outros", n: outros.reduce((s, i) => s + i.quantidade, 0), cor: CINZA }] : [])];
  const pct = (n: number) => `${Math.round(n / total * 100)}%`;
  const eraQuanto = new Map(antes.itens.filter(i => i.tipo === tipo).map(i => [i.nome, i.quantidade]));
  let passado = 0;
  const ponto = (f: number) => `${(100 + 96 * Math.sin(2 * Math.PI * f)).toFixed(2)} ${(100 - 96 * Math.cos(2 * Math.PI * f)).toFixed(2)}`;

  return (
    <Card>
      <CardHeader><CardTitle className="text-lg">{titulo}</CardTitle>{total > 0 && <CardDescription>{total} no total</CardDescription>}</CardHeader>
      <CardContent>
        {!total ? <p className="rounded-lg border border-dashed p-6 text-center text-muted-foreground">{vazio}</p> : <div className="grid gap-5">
          <svg viewBox="0 0 200 200" className="mx-auto w-full max-w-56" role="img" aria-label={`${titulo}: ${fatias.map(f => `${f.nome} ${pct(f.n)}`).join(", ")}`}>
            {fatias.map(f => {
              const a = passado / total, b = (passado += f.n) / total;
              const comum = { fill: f.cor, stroke: "var(--card)", strokeWidth: 2, className: "transition-opacity hover:opacity-80" };
              return fatias.length === 1 ? <circle key={f.nome} cx={100} cy={100} r={96} {...comum}><title>{f.nome}: {f.n}</title></circle>
                : <path key={f.nome} d={`M100 100L${ponto(a)}A96 96 0 ${b - a > 0.5 ? 1 : 0} 1 ${ponto(b)}Z`} {...comum}><title>{f.nome}: {f.n} ({pct(f.n)})</title></path>;
            })}
          </svg>
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="pb-2 font-normal">Nome</th><th className="pb-2 text-right font-normal">Qtd.</th><th className="pb-2 pl-3 text-right font-normal">Antes</th><th className="pb-2 pl-3 text-right font-normal">Valor</th></tr></thead>
            <tbody className="divide-y tabular-nums">{itens.map(i => (
              <tr key={i.nome}>
                <td className="py-2"><span className="flex items-center gap-2"><span className="size-3 shrink-0 rounded-sm" style={{ background: cor(i) }} /><span className="wrap-anywhere">{i.nome} <span className="text-muted-foreground">{pct(i.quantidade)}</span></span></span></td>
                <td className="py-2 text-right font-semibold">{i.quantidade}</td>
                <td className="py-2 pl-3 text-right text-muted-foreground">{eraQuanto.get(i.nome) ?? 0}</td>
                <td className="py-2 pl-3 text-right">{reais(i.total)}</td>
              </tr>))}</tbody>
          </table>
          {outros.length > 0 && <p className="text-sm text-muted-foreground">Os itens em cinza aparecem juntos no gráfico.</p>}
        </div>}
      </CardContent>
    </Card>
  );
}

const SERIES = [["servicos", "Serviços", "#9887ef"], ["produtos", "Produtos", "#0aac23"]] as const;

function PorDia({ modo, de, ate, dados, verDia }: { modo: Modo; de: string; ate: string; dados: Dados; verDia: (dia: string) => void }) {
  const porDia = new Map(dados.dias.map(d => [d.dia, d]));
  const dias: { dia: string; servicos: number; produtos: number }[] = [];
  for (let d = de; d <= ate; d = somar(d, 1)) dias.push(porDia.get(d) ?? { dia: d, servicos: 0, produtos: 0 });
  const maior = Math.max(...dias.map(d => d.servicos + d.produtos));
  // Topo redondo: 1, 2 ou 5 vezes uma potência de dez, em reais.
  const base = 10 ** Math.floor(Math.log10(Math.max(maior, 1000) / 100)) * 100;
  const topo = [1, 2, 5, 10].map(n => n * base).find(n => n >= maior)!;

  return (
    <Card>
      <CardHeader><CardTitle className="text-lg">Dia a dia</CardTitle><CardDescription>Toque em um dia para ver os registros.</CardDescription></CardHeader>
      <CardContent className="grid gap-3">
        <div className="flex gap-4 text-sm">{SERIES.map(([k, t, cor]) => <span key={k} className="flex items-center gap-2"><span className="size-3 rounded-sm" style={{ background: cor }} />{t}</span>)}</div>
        <div className="flex gap-2 text-xs text-muted-foreground tabular-nums">
          <div className="flex h-48 flex-col justify-between text-right">{[topo, topo / 2, 0].map(v => <span key={v} className="-my-2 leading-4">{reais(v)}</span>)}</div>
          <div className="min-w-0 flex-1">
            <div className="relative h-48">
              {[0, 50, 100].map(p => <div key={p} className="absolute inset-x-0 border-t" style={{ top: `${p}%` }} />)}
              <div className="absolute inset-0 flex">
                {dias.map(d => (
                  <Tooltip key={d.dia}>
                    <TooltipTrigger asChild>
                      <button type="button" disabled={d.dia > hoje()} onClick={() => verDia(d.dia)} className="group flex min-w-0 flex-1 flex-col justify-end gap-0.5 rounded-sm px-px outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring"
                        aria-label={`${nomeDia(d.dia)}: serviços ${reais(d.servicos)}, produtos ${reais(d.produtos)}`}>
                        {[...SERIES].reverse().map(([k, , cor]) => d[k] > 0 && <span key={k} className="mx-auto w-full max-w-6 first:rounded-t-sm" style={{ background: cor, height: `${d[k] / topo * 100}%` }} />)}
                      </button>
                    </TooltipTrigger>
                    <TooltipContent><p className="font-semibold">{nomeDia(d.dia)}</p>{SERIES.map(([k, t]) => <p key={k}>{t}: {reais(d[k])}</p>)}</TooltipContent>
                  </Tooltip>))}
              </div>
            </div>
            <div className="mt-2 flex">{dias.map((d, i) => <span key={d.dia} className="flex min-w-0 flex-1 justify-center whitespace-nowrap">{modo === "semana" ? NOMES[semana(d.dia)].slice(0, 3) : i % 5 === 0 ? +d.dia.slice(8) : ""}</span>)}</div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
