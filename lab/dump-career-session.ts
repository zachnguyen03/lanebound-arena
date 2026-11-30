import { startCareer, sessionJson, draftPreview } from "../packages/career/src/index.ts";

const session = startCareer("juniper-rush");
const draft = draftPreview(session);
console.error(
  "draft champs",
  draft.blue.map((s) => `${s.slot}:${s.champion}`).join(", "),
);
process.stdout.write(sessionJson(session));
