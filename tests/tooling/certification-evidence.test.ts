import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";

test("keeps certification evidence out of repository directories starting with two dots", async () => {
  const root = await mkdtemp(join(tmpdir(), "qti3-evidence-"));
  try {
    await mkdir(join(root, "scripts"));
    const script = join(root, "scripts/certification-evidence.mjs");
    await cp("scripts/certification-evidence.mjs", script);
    const result = spawnSync(process.execPath, [script], {
      encoding: "utf8",
      env: {
        ...process.env,
        QTI3_EXTERNAL_QTI_DIR: root,
        QTI3_CERTIFICATION_OUTPUT_DIR: join(root, "..private"),
      },
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      "Certification evidence must be stored outside the repository.",
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
