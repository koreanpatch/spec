import { readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { execSync } from "node:child_process";
import { parse as parseYaml } from "yaml";

const ROOT = resolve(import.meta.dirname, "..");
const LEXICONS_DIR = join(ROOT, "src", "lexicons");
const TMP_DIR = join(ROOT, "tmp-lexicons");
const OUT_DIR = join(ROOT, "src", "generated");

rmSync(TMP_DIR, { recursive: true, force: true });
mkdirSync(TMP_DIR, { recursive: true });
rmSync(OUT_DIR, { recursive: true, force: true });
mkdirSync(OUT_DIR, { recursive: true });

const sources = readdirSync(LEXICONS_DIR).filter((f) => /\.(json|yaml)$/.test(f));

const ids: string[] = [];

for (const file of sources) {
  const text = readFileSync(join(LEXICONS_DIR, file), "utf-8");
  const json = file.endsWith(".yaml") ? parseYaml(text) : JSON.parse(text);
  // `extends` is not part of the Lexicon language. lex-cli copies it into
  // lexicons.ts, where it fails the LexiconDoc type, so leave it out.
  for (const def of Object.values<{ extends?: string }>(json.defs)) delete def.extends;
  ids.push(json.id);
  const jsonFile = file.replace(/\.yaml$/, ".json");
  writeFileSync(join(TMP_DIR, jsonFile), JSON.stringify(json, null, 2));
}

const lexCli = join(ROOT, "node_modules", ".bin", "lex");

execSync(`${lexCli} gen-api --yes ${OUT_DIR} ${TMP_DIR}/*.json`, {
  stdio: "inherit",
  cwd: ROOT,
});

rmSync(TMP_DIR, { recursive: true, force: true });

// lex-cli prints "Invalid lexicon" for a file it cannot parse, leaves it out and
// exits 0. Fail the build if any source did not reach the output.
const generated = readFileSync(join(OUT_DIR, "lexicons.ts"), "utf-8");
const skipped = sources.filter((_, i) => !generated.includes(`id: '${ids[i]}'`));
if (skipped.length > 0) {
  console.error(`Lexicons skipped by codegen:\n  ${skipped.join("\n  ")}`);
  process.exit(1);
}

const generatedIndex = join(OUT_DIR, "index.ts");
const content = readFileSync(generatedIndex, "utf-8");

const atprotoImport = `import type {
  ComAtprotoRepoListRecords,
  ComAtprotoRepoGetRecord,
  ComAtprotoRepoCreateRecord,
  ComAtprotoRepoPutRecord,
  ComAtprotoRepoDeleteRecord,
} from '@atproto/api'
`;

const patched = content.replace(
  "import { schemas }",
  `${atprotoImport}\nimport { schemas }`,
);

writeFileSync(generatedIndex, patched);
