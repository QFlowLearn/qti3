// Run the built ESM entry point unchanged in every runtime.
import {
  assertQtiAttemptStateV1,
  createItemSession,
  parseQtiXml,
  validateAssessmentItem,
} from "../../packages/core/dist/index.js";

function check(diagnostics) {
  if (diagnostics.length) throw new Error(JSON.stringify(diagnostics));
}

function snapshot(session) {
  const state = JSON.parse(JSON.stringify(session.serialize()));
  assertQtiAttemptStateV1(state);
  return state;
}

export function exercise({ fixtures, cases, drafts }) {
  return cases.map(({ fixture, seed, steps }, index) => {
    const parsed = parseQtiXml(fixtures[fixture]);
    check(parsed.diagnostics);
    const document = parsed.document;
    check(validateAssessmentItem(document).diagnostics);
    let session = createItemSession(document, undefined, {
      randomSeed: seed,
      presentationSeed: seed,
    });
    if (!session.presentation().ok) throw new Error("Invalid presentation");
    const initial = snapshot(session);
    const key = session.correctResponses();
    const turns = steps.map(({ responses, hint }, turn) => {
      for (const [id, value] of Object.entries(responses ?? {})) check(session.respond(id, value));
      const draft = snapshot(session);
      if (drafts) {
        // Continue another runtime's saved attempt even when the host supplies a different seed.
        const prior = drafts[index][turn];
        assertQtiAttemptStateV1(prior);
        session = createItemSession(document, prior, {
          randomSeed: "replacement",
          presentationSeed: "replacement",
        });
        if (!session.presentation().ok) throw new Error("Invalid presentation");
      }
      const result = session.score(hint ? { endAttemptResponseIdentifier: "HINT" } : {});
      check(result.diagnostics);
      return { draft, scored: snapshot(session), key: session.correctResponses() };
    });
    return { initial, key, turns };
  });
}

export function runBoth({ fixtures, cases, drafts }) {
  return {
    local: exercise({ fixtures, cases }),
    restored: exercise({ fixtures, cases, drafts }),
  };
}
