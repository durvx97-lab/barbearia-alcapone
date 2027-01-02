import { useEffect, useState, type ReactNode } from "react";
import { CalendarCheckIcon, CarIcon, CreditCardIcon, MapPinIcon, MenuIcon, MessageCircleIcon, NavigationIcon, PhoneIcon, WifiIcon } from "lucide-react";
import { api, type Dados } from "./api";
import { Foto } from "./Foto";
import { Reserva } from "./Reserva";
import { hoje, NOMES, reais, rota, semana, situacao, zap } from "./util";
import { Logo } from "@/components/logo";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";

const MENU = [["#agendar", "Agendar"], ["#produtos", "Produtos"], ["#local", "Onde estamos"], [rota("meus-horarios"), "Meus horários"]];
const fora = { target: "_blank", rel: "noopener" };

function Secao({ id, titulo, texto, children }: { id: string; titulo: string; texto?: string; children: ReactNode }) {
  return (
    <section id={id} className="mx-auto w-full max-w-6xl scroll-mt-16 px-4 py-12 md:px-6 md:py-16">
      <h2 className={`text-3xl font-semibold tracking-tight text-balance ${id === "agendar" ? "text-center" : ""}`}>{titulo}</h2>
      {texto && <p className="mt-2 text-muted-foreground">{texto}</p>}
      <div className="mt-8">{children}</div>
    </section>
  );
}

export function Site() {
  const [dados, setDados] = useState<Dados | null>(null);
  const [fotos, setFotos] = useState<Record<string, string>>({});
  const [erro, setErro] = useState("");
  const [, girar] = useState(0);

  useEffect(() => {
    api.dados().then(setDados, e => setErro(e.message));
    api.fotos().then(setFotos, () => {}); // sem foto o site continua inteiro
    const t = setInterval(() => girar(n => n + 1), 60000); // mantém "aberto agora" certo
    return () => clearInterval(t);
  }, []);

  const espera = erro
    ? <Alert variant="destructive"><AlertTitle>A agenda não abriu</AlertTitle><AlertDescription>{erro}</AlertDescription></Alert>
    : <Skeleton className="h-72 w-full" />;
  const temFotos = Object.keys(fotos).length > 0;
  const status = dados ? situacao(dados.expediente) : "";

  return (
    <>
      <header className="sticky top-0 z-40 bg-background">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-2 px-4 md:px-6">
          <a href="#inicio" className="mr-auto flex items-center gap-3 font-semibold">
            <Logo className="size-10" />Barbearia Alcapone
          </a>
          <nav className="hidden md:flex" aria-label="Principal">
            {MENU.slice(1).map(([h, t]) => <Button key={h} variant="ghost" asChild><a href={h}>{t}</a></Button>)}
          </nav>
          <Button asChild className="hidden md:inline-flex"><a href="#agendar">Agendar</a></Button>
          <Sheet>
            <SheetTrigger asChild><Button variant="ghost" size="icon-lg" className="size-11 md:hidden" aria-label="Abrir menu"><MenuIcon className="size-5" /></Button></SheetTrigger>
            <SheetContent aria-describedby={undefined}>
              <SheetHeader><SheetTitle>Barbearia Alcapone</SheetTitle></SheetHeader>
              <nav className="grid gap-1 px-2" aria-label="Menu">
                {MENU.map(([h, t]) => <SheetClose key={h} asChild><Button variant="ghost" size="lg" className="justify-start" asChild><a href={h}>{t}</a></Button></SheetClose>)}
              </nav>
            </SheetContent>
          </Sheet>
        </div>
      </header>

      <main>
        <section id="inicio">
          <div className="mx-auto grid max-w-6xl items-center gap-8 px-4 py-10 md:grid-cols-[1.2fr_1fr] md:px-6 md:py-16">
            <div className="grid justify-items-start gap-5 max-md:order-last">
              {status && <Badge variant="outline" className="h-7 gap-2 px-3 text-sm">
                <span className={`size-2 rounded-full ${status.startsWith("Aberto") ? "bg-emerald-500" : "bg-muted-foreground"}`} />{status}
              </Badge>}
              <h1 className="text-4xl font-semibold tracking-tight text-balance md:text-6xl">Seu estilo, nossa arte.</h1>
              <p className="max-w-md text-lg text-pretty text-muted-foreground">
                Corte, barba e cuidados com o rosto na Vila Sândano, em Ourinhos. Marque em um minuto, sem senha.
              </p>
              <div className="flex w-full flex-wrap gap-3 max-sm:*:w-full">
                <Button size="lg" asChild><a href="#agendar"><CalendarCheckIcon />Marcar horário</a></Button>
                <Button size="lg" variant="outline" asChild><a href={zap("Olá! Vim pelo site da Barbearia Alcapone.")} {...fora}><MessageCircleIcon />WhatsApp</a></Button>
              </div>
            </div>
            <Logo className="mx-auto w-full max-w-56 md:max-w-sm" />
          </div>
        </section>

        <Secao id="agendar" titulo="Marque seu horário">
          {dados ? <Reserva dados={dados} pronto={(a, pix) => location.assign(rota(`horario/${a.codigo}`) + (pix ? "#pix" : ""))} /> : espera}
        </Secao>

        <Secao id="produtos" titulo="Pacote e produtos" texto="Reserve pelo WhatsApp e retire na barbearia.">
          <div className="grid gap-4 lg:grid-cols-[1.2fr_2fr]">
            <Card className={`border-0 bg-primary text-primary-foreground ring-0 ${temFotos ? "lg:self-start" : ""}`}>
              <CardHeader>
                <CardTitle className="text-xl">Cabelo toda semana</CardTitle>
                <CardDescription className="text-base text-primary-foreground">Quatro cortes, um por semana.</CardDescription>
              </CardHeader>
              <CardContent className="mt-auto text-5xl font-semibold tracking-tight">R$&nbsp;120</CardContent>
              <CardFooter className="border-0 bg-transparent">
                <Button size="lg" variant="secondary" className="w-full" asChild>
                  <a href={zap("Olá! Quero o pacote cabelo toda semana (4 cortes por R$ 120).")} {...fora}>Quero o pacote</a>
                </Button>
              </CardFooter>
            </Card>
            {dados ? <div className="grid gap-4 sm:grid-cols-2">{dados.produtos.map(p => (
              <Card key={p.id} size="sm" className={temFotos ? "pt-0" : undefined}>
                {temFotos && <Foto src={fotos[p.id]} nome={p.nome} className="aspect-4/3 w-full rounded-t-xl" />}
                <CardHeader><CardTitle>{p.nome}</CardTitle></CardHeader>
                <CardContent className="mt-auto flex items-center justify-between">
                  <span className="text-2xl font-semibold tabular-nums">{reais(p.preco)}</span>
                  {p.esgotado ? <Badge variant="secondary" className="h-7 px-3 text-sm">Esgotado</Badge>
                    : <Button variant="outline" className="h-10" asChild><a href={zap(`Olá! Quero reservar: ${p.nome} (${reais(p.preco)}).`)} {...fora}>Reservar</a></Button>}
                </CardContent>
              </Card>
            ))}</div> : espera}
          </div>
        </Secao>

        <Secao id="local" titulo="Onde estamos">
          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="overflow-hidden pt-0">
              <iframe title="Mapa da Barbearia Alcapone" loading="lazy" referrerPolicy="no-referrer" className="h-64 w-full border-0 bg-muted"
                src="https://maps.google.com/maps?q=-22.9735508,-49.85493088&z=16&hl=pt-BR&output=embed" />
              <CardContent className="grid gap-4">
                <address className="flex gap-3 text-base not-italic"><MapPinIcon className="mt-1 size-4 shrink-0" />
                  <span>Av. Jacinto Ferreira de Sá, 1837<br />Vila Sândano, Ourinhos/SP, 19914-080</span></address>
                <div className="flex flex-wrap gap-3">
                  <Button className="h-11" asChild><a href="https://www.google.com/maps/dir/?api=1&destination=-22.9735508,-49.85493088" {...fora}><NavigationIcon />Como chegar</a></Button>
                  <Button className="h-11" variant="outline" asChild><a href="tel:+5514999031036"><PhoneIcon />(14) 99903-1036</a></Button>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle className="text-lg">Horário de atendimento</CardTitle></CardHeader>
              <CardContent className="grid gap-5">
                {dados ? <Table className="text-base"><TableBody>
                  {[1, 2, 3, 4, 5, 6, 0].map(i => {
                    const e = dados.expediente.find(x => x.dia === i), agora = i === semana(hoje());
                    return <TableRow key={i} className={agora ? "bg-muted/50 font-semibold" : undefined}>
                      <TableCell>{NOMES[i]}{agora && " (hoje)"}</TableCell>
                      <TableCell className="text-right tabular-nums">{e?.abre ? `${e.abre} às ${e.fecha}` : "Fechado"}</TableCell>
                    </TableRow>;
                  })}
                </TableBody></Table> : espera}
                <ul className="grid gap-2 text-muted-foreground [&_svg]:size-4 *:flex *:items-center *:gap-3">
                  <li><WifiIcon />Wi-fi</li>
                  <li><CarIcon />Estacionamento</li>
                  <li><CreditCardIcon />Dinheiro, crédito e débito</li>
                </ul>
              </CardContent>
            </Card>
          </div>
        </Secao>
      </main>

      <footer>
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-6 text-sm text-muted-foreground md:px-6">
          <span>Barbearia Alcapone, desde 2018</span>
          <Button variant="ghost" className="h-11" asChild><a href={rota("painel")}>Área da equipe</a></Button>
        </div>
      </footer>
    </>
  );
}
