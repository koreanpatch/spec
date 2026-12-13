# Extending SPEC Lexicons

## How Lexicons Work

The API endpoints and data types in SPEC are defined by lexicon files, written as JSON in ATProto's [Lexicon v1](https://atproto.com/specs/lexicon) schema language. TypeScript types and XRPC client methods are generated from them.

## File Location

```
packages/spec-sdk/src/lexicons/
  tools.spec.oauth.defs.json
  tools.spec.oauth.par.json
  tools.spec.account.defs.json
  ...
```

Filename = NSID. `tools.spec.oauth.par.json` defines the `tools.spec.oauth.par` lexicon.

## Adding a New Endpoint

Create a JSON file named after your NSID. This is `tools.spec.account.get.json`:

```json
{
  "lexicon": 1,
  "id": "tools.spec.account.get",
  "description": "Get account information by DID.",
  "defs": {
    "main": {
      "type": "query",
      "parameters": {
        "type": "params",
        "required": ["did"],
        "properties": {
          "did": { "type": "string", "format": "did" }
        }
      },
      "output": {
        "encoding": "application/json",
        "schema": { "type": "ref", "ref": "tools.spec.account.defs#accountInfo" }
      },
      "errors": [{ "name": "AccountNotFound" }]
    }
  }
}
```

## Adding Shared Types

Group related types in a `*.defs` lexicon. Part of `tools.spec.account.defs.json`:

```json
{
  "lexicon": 1,
  "id": "tools.spec.account.defs",
  "defs": {
    "createAccountOutput": {
      "type": "object",
      "required": ["did", "handle"],
      "properties": {
        "did": { "type": "string", "format": "did" },
        "handle": { "type": "string", "format": "handle" }
      }
    }
  }
}
```

## Generate Types

After adding or modifying any lexicon:

```sh
pnpm generate
```

This runs the pipeline: JSON lexicons -> `@atproto/lex-cli gen-api` -> TypeScript in `packages/spec-sdk/src/generated/`.

An invalid lexicon fails the build. Before writing one, read the writing rules (no floats, no inline nested objects, `minLength` / `maxLength` for array limits, no underscores in NSIDs) under [Known build issues in AGENTS.md](AGENTS.md#known-build-issues-read-before-touching-codegen).

## NSID Convention

```
tools.spec.<domain>.<name>
tools.spec.<domain>.defs        (shared types for domain)
```

Some names have more than one segment, such as `tools.spec.event.word.saved`.

Domains so far: `account`, `content`, `event`, `learner`, `lifecycle`, `mining`, `oauth`, `profile`, `registry`, `srs`.

## Primary Types

- `query` -- HTTP GET, read-only
- `procedure` -- HTTP POST, mutations
- `record` -- storable data objects
- `subscription` -- WebSocket event streams

## Key Rules

1. Every lexicon file has exactly one NSID (`id` field)
2. The `main` definition is the primary type (query/procedure/record)
3. Non-main definitions are shared types referenced via `#fragmentName`
4. Cross-file references use full NSID: `tools.spec.account.defs#accountInfo`
5. New fields on existing types must be optional (backward compatibility)
6. Removing required fields is a breaking change -- create a new NSID instead

## Forking and Customizing

To create your own namespace:

1. Fork this repo
2. Rename the `tools.spec` prefix to `com.yourorg` in each lexicon's filename, `id` and `ref`s
3. Run `pnpm generate`
