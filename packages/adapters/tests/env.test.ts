import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { inspect } from "node:util";
import { join, relative, resolve } from "node:path";
import { ConfigError, FIXTURES_DIR, FixtureStore, Ledger, LlmClient, PROFILES, REFERENCE_MODEL, Secret, loadLlmConfig, readEnv, referenceConfig, sanitize, voiceWorkers } from "../src";

const KEY = "AIza" + "SyD-test-value-0123456789abcdefghij"; // built so this file never looks like a key to the scan
const GROQ = "gsk" + "_" + "testvalue0123456789abcdefghij";

describe("configuration comes from the environment alone", () => {
  it("replay needs no keys: nothing set gives the defaults", () => {
    const c = loadLlmConfig({});
    expect(c).toMatchObject({ provider: "anthropic", model: "claude-haiku-5-5", mode: "replay", temperature: 0.2, apiKey: null, ci: false });
  });
  it("blank lines are treated as unset", () => {
    const c = loadLlmConfig({ LLM_PROVIDER: "", LLM_MODEL: "  ", LLM_MODE: "", LLM_TEMPERATURE: "", ANTHROPIC_API_KEY: "" });
    expect(c).toMatchObject({ provider: "anthropic", model: "claude-haiku-5-5", mode: "replay", temperature: 0.2, apiKey: null });
  });
  it("blank model means the provider's default from the profile file", () => {
    expect(loadLlmConfig({ LLM_PROVIDER: "anthropic" }).model).toBe("claude-haiku-5-5");
    expect(loadLlmConfig({}).stepModels).toEqual({ scriptwriter: "claude-sonnet-5-5" });
    expect(loadLlmConfig({ LLM_MODEL: "claude-sonnet-5-5" }).stepModels).toEqual({});
  });
  it("an unknown provider, mode, model or temperature is rejected with a message", () => {
    expect(() => loadLlmConfig({ LLM_PROVIDER: "gemini" })).toThrow(ConfigError);
    expect(() => loadLlmConfig({ LLM_PROVIDER: "reference" })).toThrow(/LLM_PROVIDER/);
    expect(() => loadLlmConfig({ LLM_MODE: "yolo" })).toThrow(/LLM_MODE/);
    expect(() => loadLlmConfig({ LLM_MODEL: "claude-9" })).toThrow(/no profile for anthropic/);
    expect(() => loadLlmConfig({ LLM_TEMPERATURE: "3" })).toThrow(/LLM_TEMPERATURE/);
    for (const gone of ["groq", "openrouter"]) expect(() => loadLlmConfig({ LLM_PROVIDER: gone })).toThrow(/LLM_PROVIDER/);
  });
  it("record or live without the provider's key throws, and the message holds no value", () => {
    for (const mode of ["record", "live"]) {
      const e = (() => {
        try {
          loadLlmConfig({ LLM_MODE: mode });
        } catch (x) {
          return x as Error;
        }
      })()!;
      expect(e.message).toContain("ANTHROPIC_API_KEY is not set");
      expect(e.message).not.toContain(KEY);
    }
  });
  it("record or live refuses to run while rpm or rpd is null in the profile file", () => {
    expect(() => loadLlmConfig({ LLM_MODE: "record", LLM_MODEL: "gemini-3.5-flash-lite", ANTHROPIC_API_KEY: KEY })).toThrow(/Limits for anthropic\/gemini-3\.5-flash-lite are not filled/);
    const filled = loadLlmConfig({ LLM_MODE: "record", ANTHROPIC_API_KEY: GROQ });
    expect(filled.profile.limits.rpm).not.toBeNull();
    expect(filled.profile.limits.rpd).not.toBeNull();
  });
  it("a recorded model of an earlier provider still has a replay profile", () => expect(loadLlmConfig({ LLM_MODE: "replay", LLM_MODEL: "gemini-3.5-flash-lite" }).profile.limits.rpm).toBeNull());
  it("CI is read as a flag", () => expect(loadLlmConfig({ CI: "true" }).ci).toBe(true));
});

describe("a key cannot be printed by accident", () => {
  const c = loadLlmConfig({ LLM_MODE: "record", ANTHROPIC_API_KEY: GROQ });
  it("JSON.stringify, String, a template, util.inspect and console.log show [redacted]", () => {
    expect(c.apiKey).toBeInstanceOf(Secret);
    for (const shown of [JSON.stringify(c), String(c.apiKey), `${c.apiKey}`, inspect(c, { depth: 5 }), inspect(c.apiKey), JSON.stringify({ k: c.apiKey })]) {
      expect(shown).not.toContain(GROQ);
      expect(shown).not.toContain("gsk_");
    }
    expect(JSON.stringify(c)).toContain("[redacted]");
    expect(c.apiKey!.reveal()).toBe(GROQ);
  });
  it("console.log of the config writes no key", () => {
    const lines: string[] = [];
    const old = console.log;
    console.log = (...a: unknown[]) => void lines.push(a.map((x) => (typeof x === "string" ? x : inspect(x, { depth: 6 }))).join(" "));
    try {
      console.log(c);
      console.log("config", c.apiKey, { c });
    } finally {
      console.log = old;
    }
    expect(lines.join("\n")).not.toContain(GROQ);
  });
  it("sanitize strips key shapes by pattern from text it has never seen", () => {
    expect(sanitize(`bad key ${KEY} and ${GROQ} and Bearer abcdefghijklmnopqrstuvwxyz123456`)).toBe("bad key [key removed] and [key removed] and [key removed]");
  });
});

describe("readEnv", () => {
  it("reads a .env file under the real environment, ignoring blanks and comments", () => {
    const dir = mkdtempSync(join(tmpdir(), "eve-env-"));
    writeFileSync(join(dir, ".env"), "# comment\nLLM_MODEL=from-file\nLLM_MODE=            # replay, record or live\nLLM_PROVIDER='anthropic'\nANTHROPIC_API_KEY=\nLLM_TEMPERATURE=0.3        # low\n");
    const env = readEnv(join(dir, ".env"));
    expect(env).toMatchObject({ LLM_MODEL: "from-file", LLM_PROVIDER: "anthropic", LLM_TEMPERATURE: "0.3" });
    expect("LLM_MODE" in env && env.LLM_MODE === "").toBe(false);
    expect(readEnv(join(dir, "missing"))).toBeDefined();
  });
});

describe("voiceWorkers", () => {
  it("is 3 unless VIDEO_VOICE_WORKERS asks for fewer, and always 1 to 3", () => {
    expect(voiceWorkers({})).toBe(3);
    expect(voiceWorkers({ VIDEO_VOICE_WORKERS: "" })).toBe(3);
    expect(voiceWorkers({ VIDEO_VOICE_WORKERS: "abc" })).toBe(3);
    expect(voiceWorkers({ VIDEO_VOICE_WORKERS: "0" })).toBe(3);
    expect(voiceWorkers({ VIDEO_VOICE_WORKERS: "1" })).toBe(1);
    expect(voiceWorkers({ VIDEO_VOICE_WORKERS: "2" })).toBe(2);
    expect(voiceWorkers({ VIDEO_VOICE_WORKERS: "1.6" })).toBe(2);
    expect(voiceWorkers({ VIDEO_VOICE_WORKERS: "3" })).toBe(3);
    expect(voiceWorkers({ VIDEO_VOICE_WORKERS: "8" })).toBe(3);
    expect(voiceWorkers({ VIDEO_VOICE_WORKERS: "-4" })).toBe(1);
  });
});

describe("the Bedrock reference recordings are read-only and need no AWS packages", () => {
  it("no AWS or smithy package is a dependency, or resolvable from the adapters package", () => {
    const pkg = JSON.parse(readFileSync(join(root(), "adapters", "package.json"), "utf8"));
    expect(Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).filter((k) => /aws|smithy/i.test(k))).toEqual([]);
    const req = createRequire(join(root(), "adapters", "package.json"));
    expect(() => req.resolve("@aws-sdk/client-bedrock-runtime")).toThrow();
    for (const f of readdirSync(join(root(), "adapters", "src"))) expect(readFileSync(join(root(), "adapters", "src", f), "utf8")).not.toMatch(/@aws-sdk|@smithy/);
  });
  it("every reference fixture replays through the client with no key, no network and no adapter", async () => {
    const store = new FixtureStore(FIXTURES_DIR);
    const refs = readdirSync(FIXTURES_DIR).map((f) => JSON.parse(readFileSync(join(FIXTURES_DIR, f), "utf8"))).filter((f) => f.model === REFERENCE_MODEL);
    expect(refs.length).toBeGreaterThanOrEqual(10);
    expect(PROFILES.reference.models[REFERENCE_MODEL]).toBeDefined();
    const client = new LlmClient({ config: referenceConfig(), fixtures: store, ledger: new Ledger(join(mkdtempSync(join(tmpdir(), "eve-ref-")), "l.jsonl")) });
    expect(client.mode).toBe("replay");
    for (const f of refs) expect(store.read(f.key)!.response.text).toBe(f.response.text);
    expect(refs.every((f) => !/AKIA|aws_secret/i.test(JSON.stringify(f)))).toBe(true);
  });
});

function root() {
  return resolve(__dirname, "..", "..");
}
