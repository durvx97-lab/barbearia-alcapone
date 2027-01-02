import { useEffect, useState } from "react";
import { api, type Balanco as Periodo, type Dados, type LinhaBalanco, type TipoVenda } from "./api";
import { diaMes, hoje, NOMES, reais, semana, somar } from "./util";
import { doProfissional, EscolherProfissional, Navegar, nomeDia, nomeProfissional, Numero, SEM } from "./Vendas";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FieldError } from "@/components/ui/field";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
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

const chaveItem = (l: { tipo: TipoVenda; nome: string }) => `${l.tipo}:${l.nome}`;
const valor = (l: LinhaBalanco[], t?: TipoVenda) => l.reduce((s, x) => s + (!t || x.tipo === t ? x.total : 0), 0);
const quantos = (l: LinhaBalanco[]) => l.reduce((s, x) => s + x.quantidade, 0);

export function Balanco({ dados: cadastro, prof, setProf, verDia }: { dados: Dados; prof: string; setProf: (p: string) => void; verDia: (dia: string) => void }) {
  const [modo, setModo] = useState<Modo>("dia");
  const [dia, setDia] = useState(hoje());
  const [item, setItem] = useState("todos");
  const [dados, setDados] = useState<{ agora: Periodo; antes: Periodo } | null>(null);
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

  const filtrar = (p?: Periodo) => (p?.linhas ?? []).filter(l => doProfissional(prof, l) && (item === "todos" || chaveItem(l) === item));
  const agora = filtrar(dados?.agora), antes = filtrar(dados?.antes);
  const quando = ANTES[modo] + (andamento ? `, até ${diaMes(ateAntes)}` : "");
  const nota = (n: number, a: number, formato: (v: number) => string) => {
    const pct = a && modo !== "dia" ? Math.round((n - a) / a * 100) : null;
    return `${quando}: ${formato(a)}${pct === null ? "" : ` (${pct > 0 ? "+" : pct < 0 ? "−" : ""}${Math.abs(pct)}%)`}`;
  };
  const pendentes = (dados?.agora.pendentes ?? []).filter(p => doProfissional(prof, { profissional_id: p })).length;

  // O que está à venda hoje mais o que saiu no período (pode já ter sido removido).
  const nomes = (t: TipoVenda) => [...new Set([...cadastro[t === "servico" ? "servicos" : "produtos"].map(x => x.nome),
    ...(dados ? [...dados.agora.linhas, ...dados.antes.linhas] : []).filter(l => l.tipo === t).map(l => l.nome),
    ...(item.startsWith(t + ":") ? [item.slice(t.length + 1)] : [])])];
  const nomeItem = item.slice(item.indexOf(":") + 1);
  const porProfissional = (titulo: string) => <Pizza titulo={titulo} vazio="Nada neste período." medida={item === "todos" ? "total" : "quantidade"}
    agora={agora} antes={antes} nome={l => nomeProfissional(cadastro, l.profissional_id)} />;

  return (
    <div className="grid gap-6">
      <div className="grid gap-3">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <Tabs value={modo} onValueChange={m => { setModo(m as Modo); setDia(hoje()); }} className="max-sm:w-full">
            <TabsList className="h-auto! max-sm:w-full">{MODOS.map(([v, t]) => <TabsTrigger key={v} value={v} className="min-h-10 px-4">{t}</TabsTrigger>)}</TabsList>
          </Tabs>
          <Navegar texto={nomePeriodo(modo, de, ate)} voltar={() => setDia(somar(de, -1))} avancar={ate < hoje() ? () => setDia(somar(ate, 1)) : undefined} />
        </div>
        <div className="flex flex-wrap gap-3 max-sm:*:w-full">
          <EscolherProfissional dados={cadastro} prof={prof} setProf={setProf} />
          <Select value={item} onValueChange={setItem}>
            <SelectTrigger aria-label="Serviço ou produto" className="h-10! sm:w-64"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="todos" className="min-h-10">Todos os serviços e produtos</SelectItem>
              {([["servico", "Serviços"], ["produto", "Produtos"]] as const).map(([t, titulo]) => <SelectGroup key={t}><SelectLabel>{titulo}</SelectLabel>
                {nomes(t).map(n => <SelectItem key={n} value={`${t}:${n}`} className="min-h-10">{n}</SelectItem>)}</SelectGroup>)}
            </SelectContent>
          </Select>
        </div>
      </div>
      {erro && <FieldError>{erro}</FieldError>}
      {!dados ? !erro && <Skeleton className="h-96 w-full" /> : <>
        {pendentes > 0 && <Alert><AlertDescription className="flex flex-wrap items-center gap-3">
          <span className="flex-1">{pendentes === 1 ? "1 horário já passou e não foi concluído. Ele ainda não entra" : `${pendentes} horários já passaram e não foram concluídos. Eles ainda não entram`} nesta conta.</span>
          {modo === "dia" && <Button variant="outline" className="h-10" onClick={() => verDia(de)}>Resolver</Button>}
        </AlertDescription></Alert>}
        {item === "todos" ? <>
          <div className="grid gap-4 md:grid-cols-3">
            <Numero titulo="Total" valor={reais(valor(agora))} nota={nota(valor(agora), valor(antes), reais)} />
            <Numero titulo="Serviços" valor={reais(valor(agora, "servico"))} nota={nota(valor(agora, "servico"), valor(antes, "servico"), reais)} />
            <Numero titulo="Produtos" valor={reais(valor(agora, "produto"))} nota={nota(valor(agora, "produto"), valor(antes, "produto"), reais)} />
          </div>
          <div className="grid items-start gap-4 lg:grid-cols-2">
            {prof === "todos" && porProfissional("Quanto cada um faturou")}
            <Pizza titulo="Serviços que mais saem" vazio="Nenhum serviço neste período." medida="quantidade" nome={l => l.nome}
              agora={agora.filter(l => l.tipo === "servico")} antes={antes.filter(l => l.tipo === "servico")} />
            <Pizza titulo="Produtos que mais vendem" vazio="Nenhum produto vendido neste período." medida="quantidade" nome={l => l.nome}
              agora={agora.filter(l => l.tipo === "produto")} antes={antes.filter(l => l.tipo === "produto")} />
          </div>
        </> : <>
          <div className="grid gap-4 md:grid-cols-2">
            <Numero titulo={`${nomeItem}: quantidade`} valor={String(quantos(agora))} nota={nota(quantos(agora), quantos(antes), String)} />
            <Numero titulo={`${nomeItem}: valor`} valor={reais(valor(agora))} nota={nota(valor(agora), valor(antes), reais)} />
          </div>
          {prof === "todos" && <div className="grid items-start gap-4 lg:grid-cols-2">{porProfissional(item.startsWith("servico") ? "Quem mais fez" : "Quem mais vendeu")}</div>}
        </>}
        {modo !== "dia" && <PorDia modo={modo} de={de} ate={ate} linhas={agora} so={item === "todos" ? null : item.split(":")[0] as TipoVenda} verDia={verDia} />}
      </>}
    </div>
  );
}

// Cores conferidas para fundo escuro e daltonismo, nesta ordem. O resto fica cinza, em "Outros".
const CORES = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b"];
const CINZA = "#8a8a8a";

// Cada nome guarda a sua cor ao trocar de período, para dar para comparar os gráficos.
const guardadas = new Map<string, number>();
function darCores(nomes: string[]) {
  const usadas = new Map<number, string>();
  const novos = nomes.filter(n => {
    const c = guardadas.get(n);
    if (c === undefined || usadas.has(c)) return true;
    usadas.set(c, n);
    return false;
  });
  for (const n of novos) {
    const c = CORES.findIndex((_, i) => !usadas.has(i));
    usadas.set(c, n);
    guardadas.set(n, c);
  }
  return [...usadas].sort((a, b) => a[0] - b[0]); // vizinhos sempre com cores fáceis de separar
}

type Fatia = { nome: string; quantidade: number; total: number };
function juntar(linhas: LinhaBalanco[], nome: (l: LinhaBalanco) => string) {
  const m = new Map<string, Fatia>();
  for (const l of linhas) {
    const f = m.get(nome(l)) ?? { nome: nome(l), quantidade: 0, total: 0 };
    m.set(f.nome, { ...f, quantidade: f.quantidade + l.quantidade, total: f.total + l.total });
  }
  return m;
}

function Pizza({ titulo, vazio, medida, nome, agora, antes }: {
  titulo: string; vazio: string; medida: "quantidade" | "total"; nome: (l: LinhaBalanco) => string; agora: LinhaBalanco[]; antes: LinhaBalanco[];
}) {
  const itens = [...juntar(agora, nome).values()].sort((a, b) => b[medida] - a[medida] || b.total - a.total || a.nome.localeCompare(b.nome));
  const era = juntar(antes, nome);
  const mostrar = (n: number) => medida === "total" ? reais(n) : String(n);
  const total = itens.reduce((s, i) => s + i[medida], 0);
  const outros = itens.slice(CORES.length);
  const cores = darCores(itens.slice(0, CORES.length).map(i => i.nome));
  const cor = (n: string) => CORES[cores.find(c => c[1] === n)?.[0] ?? -1] ?? CINZA;
  const fatias = [...cores.map(([, n]) => ({ nome: n, n: itens.find(i => i.nome === n)![medida], cor: cor(n) })),
    ...(outros.length ? [{ nome: "Outros", n: outros.reduce((s, i) => s + i[medida], 0), cor: CINZA }] : [])].filter(f => f.n > 0);
  const pct = (n: number) => `${Math.round(n / total * 100)}%`;
  let passado = 0;
  const ponto = (f: number) => `${(100 + 96 * Math.sin(2 * Math.PI * f)).toFixed(2)} ${(100 - 96 * Math.cos(2 * Math.PI * f)).toFixed(2)}`;
  const numero = "py-2 pl-3 text-right", cabeca = "pb-2 pl-3 text-right font-normal";

  return (
    <Card>
      <CardHeader><CardTitle className="text-lg">{titulo}</CardTitle>{total > 0 && <CardDescription>{mostrar(total)} no total</CardDescription>}</CardHeader>
      <CardContent>
        {!total ? <p className="rounded-lg border border-dashed p-6 text-center text-muted-foreground">{vazio}</p> : <div className="grid gap-5">
          <svg viewBox="0 0 200 200" className="mx-auto w-full max-w-56" role="img" aria-label={`${titulo}: ${fatias.map(f => `${f.nome} ${pct(f.n)}`).join(", ")}`}>
            {fatias.map(f => {
              const a = passado / total, b = (passado += f.n) / total;
              const comum = { fill: f.cor, stroke: "var(--card)", strokeWidth: 2, className: "transition-opacity hover:opacity-80" };
              return fatias.length === 1 ? <circle key={f.nome} cx={100} cy={100} r={96} {...comum}><title>{f.nome}: {mostrar(f.n)}</title></circle>
                : <path key={f.nome} d={`M100 100L${ponto(a)}A96 96 0 ${b - a > 0.5 ? 1 : 0} 1 ${ponto(b)}Z`} {...comum}><title>{f.nome}: {mostrar(f.n)} ({pct(f.n)})</title></path>;
            })}
          </svg>
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="pb-2 font-normal">Nome</th><th className={cabeca}>Qtd.</th>
              {medida === "quantidade" && <th className={cabeca}>Antes</th>}<th className={cabeca}>Valor</th>{medida === "total" && <th className={cabeca}>Antes</th>}</tr></thead>
            <tbody className="divide-y tabular-nums">{itens.map(i => {
              const anterior = <td className={`${numero} text-muted-foreground`}>{mostrar(era.get(i.nome)?.[medida] ?? 0)}</td>;
              return <tr key={i.nome}>
                <td className="py-2"><span className="flex items-center gap-2"><span className="size-3 shrink-0 rounded-sm" style={{ background: cor(i.nome) }} /><span className="wrap-anywhere">{i.nome} <span className="text-muted-foreground">{pct(i[medida])}</span></span></span></td>
                <td className={`${numero} ${medida === "quantidade" ? "font-semibold" : ""}`}>{i.quantidade}</td>
                {medida === "quantidade" && anterior}
                <td className={`${numero} ${medida === "total" ? "font-semibold" : ""}`}>{reais(i.total)}</td>
                {medida === "total" && anterior}
              </tr>;
            })}</tbody>
          </table>
          {outros.length > 0 && <p className="text-sm text-muted-foreground">Os itens em cinza aparecem juntos no gráfico.</p>}
          {itens.some(i => i.nome === SEM) && <p className="text-sm text-muted-foreground">“{SEM}” é a venda registrada sem dizer quem vendeu.</p>}
        </div>}
      </CardContent>
    </Card>
  );
}

const SERIES = [["servico", "Serviços", "#9887ef"], ["produto", "Produtos", "#0aac23"]] as const;

function PorDia({ modo, de, ate, linhas, so, verDia }: { modo: Modo; de: string; ate: string; linhas: LinhaBalanco[]; so: TipoVenda | null; verDia: (dia: string) => void }) {
  const series = SERIES.filter(([t]) => !so || t === so);
  const dias: { dia: string; servico: number; produto: number }[] = [];
  for (let d = de; d <= ate; d = somar(d, 1)) {
    const l = linhas.filter(x => x.dia === d);
    dias.push({ dia: d, servico: valor(l, "servico"), produto: valor(l, "produto") });
  }
  const maior = Math.max(...dias.map(d => d.servico + d.produto));
  // Topo redondo: 1, 2 ou 5 vezes uma potência de dez, em reais.
  const base = 10 ** Math.floor(Math.log10(Math.max(maior, 1000) / 100)) * 100;
  const topo = [1, 2, 5, 10].map(n => n * base).find(n => n >= maior)!;

  return (
    <Card>
      <CardHeader><CardTitle className="text-lg">Dia a dia</CardTitle><CardDescription>Toque em um dia para ver os registros.</CardDescription></CardHeader>
      <CardContent className="grid gap-3">
        {!so && <div className="flex gap-4 text-sm">{series.map(([k, t, cor]) => <span key={k} className="flex items-center gap-2"><span className="size-3 rounded-sm" style={{ background: cor }} />{t}</span>)}</div>}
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
                        aria-label={`${nomeDia(d.dia)}: ${series.map(([k, t]) => `${t.toLowerCase()} ${reais(d[k])}`).join(", ")}`}>
                        {[...series].reverse().map(([k, , cor]) => d[k] > 0 && <span key={k} className="mx-auto w-full max-w-6 first:rounded-t-sm" style={{ background: cor, height: `${d[k] / topo * 100}%` }} />)}
                      </button>
                    </TooltipTrigger>
                    <TooltipContent><div><p className="font-semibold">{nomeDia(d.dia)}</p>{series.map(([k, t]) => <p key={k}>{t}: {reais(d[k])}</p>)}</div></TooltipContent>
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
