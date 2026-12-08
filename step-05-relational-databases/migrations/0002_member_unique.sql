-- One membership per person per company. Better Auth's API already refuses a
-- duplicate, but a row added another way (a script, a manual insert) could
-- otherwise give the same person two roles in one company, and the role
-- check would pick one unpredictably.
CREATE UNIQUE INDEX IF NOT EXISTS "member_organizationId_userId_unique" ON "member" ("organizationId", "userId");
