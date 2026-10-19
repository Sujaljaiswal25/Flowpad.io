-- Task 4.3: at most one share link per role per canvas.
--
-- Safe on existing data: if a canvas already has several links for the same role, the
-- NEWEST one (latest "createdAt", then highest "id") is kept and the older ones are deleted
-- (revoked) before the unique index is created. Deleting a link never removes members who
-- already joined through it (LLD 4), so nobody loses access; only the older URLs stop working.
DELETE FROM "ShareLink" AS old
USING "ShareLink" AS newer
WHERE old."canvasId" = newer."canvasId"
  AND old."role" = newer."role"
  AND (old."createdAt", old."id") < (newer."createdAt", newer."id");

-- The unique index leads with "canvasId", so it replaces the plain canvasId index.
DROP INDEX "ShareLink_canvasId_idx";

-- CreateIndex
CREATE UNIQUE INDEX "ShareLink_canvasId_role_key" ON "ShareLink"("canvasId", "role");
