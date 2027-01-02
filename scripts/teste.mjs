// npm run teste: abre o site com um banco em memória, sem precisar do Supabase.
// Só aceita conexões deste computador. Tudo some ao fechar.
import { readFile } from "node:fs/promises";
import { createServer as http } from "node:http";
import { createServer, loadEnv } from "vite";
import { chamar, criarBanco, criarCliente } from "./banco.mjs";
import { CONTAS, exemplos, pixSimulado } from "./base.mjs";

const env = loadEnv("teste", process.cwd(), "");
const db = await criarBanco();
const fotos = {};
for (const n of ["pomada-caramelo", "pomada-efeito-seco", "pomada-matte", "shampoo-arsenal-da-barba"])
  fotos[n] = "data:image/jpeg;base64," + (await readFile(new URL(`../src/demo/fotos/${n}.jpg`, import.meta.url), "base64"));
await db.transaction(tx => exemplos(tx, fotos));
const b64 = o => Buffer.from(JSON.stringify(o)).toString("base64url");
const validade = Math.floor(Date.now() / 1000) + 86400;
const pessoas = new Map(); // token -> pessoa logada
function entrar(id, email) {
  const user = { id, aud: "authenticated", role: "authenticated", email, app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const token = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: id, exp: validade, role: "authenticated" })}.teste`;
  pessoas.set(token, user);
  return { access_token: token, refresh_token: "teste", token_type: "bearer", expires_in: 86400, expires_at: validade, user };
}

http(async (req, res) => {
  const responder = (status, corpo) => {
    res.writeHead(status, {
      "content-type": "application/json", "access-control-allow-origin": "*",
      "access-control-allow-headers": req.headers["access-control-request-headers"] ?? "*",
    });
    res.end(corpo === undefined ? "" : JSON.stringify(corpo));
  };
  if (req.method === "OPTIONS") return responder(200);
  let texto = "";
  for await (const p of req) texto += p;
  const { pathname } = new URL(req.url, "http://x");
  try {
    const corpo = texto ? JSON.parse(texto) : {};
    const pessoa = pessoas.get((req.headers.authorization ?? "").replace("Bearer ", ""));
    if (pathname === "/auth/v1/otp") {
      console.log(`  Código para ${corpo.email}: ${env.VITE_TESTE_CODIGO}`);
      return responder(200, {});
    }
    if (pathname === "/auth/v1/verify") {
      if (corpo.token !== env.VITE_TESTE_CODIGO)
        return responder(403, { code: 403, error_code: "otp_expired", msg: "Token has expired or is invalid" });
      const email = corpo.email.toLowerCase();
      return responder(200, entrar(await criarCliente(db, email), email));
    }
    if (pathname === "/auth/v1/token") {
      if (!CONTAS[corpo.email] || corpo.password !== env.TESTE_SENHA)
        return responder(400, { code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" });
      return responder(200, entrar(CONTAS[corpo.email], corpo.email));
    }
    if (pathname === "/auth/v1/user") return pessoa ? responder(200, pessoa) : responder(401, { code: 401, msg: "sem login" });
    if (pathname === "/auth/v1/logout") return responder(200, {});
    if (pathname.startsWith("/rest/v1/rpc/")) {
      return responder(200, (await chamar(db, pathname.split("/").pop(), corpo, pessoa?.id)) ?? null);
    }
    if (pathname === "/functions/v1/pix") return responder(200, await pixSimulado(db, corpo));
    responder(404, { message: "não existe" });
  } catch (e) {
    responder(400, { code: e.code, message: e.message });
  }
}).listen(+new URL(env.VITE_SUPABASE_URL).port, "127.0.0.1");

const vite = await createServer({ mode: "teste", server: { host: "127.0.0.1", port: 5173 } });
await vite.listen();
vite.printUrls();
console.log(`  Painel: /painel  (acesso de teste no arquivo .env.teste). Código dos clientes: ${env.VITE_TESTE_CODIGO}`);
