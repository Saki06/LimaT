ALTER TABLE "Announcement"
  ADD COLUMN IF NOT EXISTS "authorName" TEXT DEFAULT 'Principal''s Office',
  ADD COLUMN IF NOT EXISTS "authorRole" TEXT DEFAULT 'ADMIN',
  ADD COLUMN IF NOT EXISTS "category" TEXT DEFAULT 'GENERAL',
  ADD COLUMN IF NOT EXISTS "priority" TEXT DEFAULT 'normal',
  ADD COLUMN IF NOT EXISTS "targetAudience" TEXT DEFAULT 'Platform-Wide (Everyone)';

ALTER TABLE "PackageSubscription"
  ADD COLUMN IF NOT EXISTS "bankRefNo" TEXT,
  ADD COLUMN IF NOT EXISTS "paymentMethod" TEXT DEFAULT 'CARD',
  ADD COLUMN IF NOT EXISTS "paymentNotes" TEXT,
  ADD COLUMN IF NOT EXISTS "receiptNo" TEXT,
  ADD COLUMN IF NOT EXISTS "slipFileName" TEXT,
  ADD COLUMN IF NOT EXISTS "slipUrl" TEXT;

ALTER TABLE "ParentProfile"
  ADD COLUMN IF NOT EXISTS "address" TEXT,
  ADD COLUMN IF NOT EXISTS "bio" TEXT,
  ADD COLUMN IF NOT EXISTS "dob" TEXT,
  ADD COLUMN IF NOT EXISTS "gender" TEXT,
  ADD COLUMN IF NOT EXISTS "medium" TEXT;

ALTER TABLE "StudentProfile"
  ADD COLUMN IF NOT EXISTS "address" TEXT,
  ADD COLUMN IF NOT EXISTS "bio" TEXT,
  ADD COLUMN IF NOT EXISTS "city" TEXT,
  ADD COLUMN IF NOT EXISTS "district" TEXT,
  ADD COLUMN IF NOT EXISTS "dob" TEXT,
  ADD COLUMN IF NOT EXISTS "emergencyContact" TEXT,
  ADD COLUMN IF NOT EXISTS "examYear" TEXT,
  ADD COLUMN IF NOT EXISTS "gender" TEXT,
  ADD COLUMN IF NOT EXISTS "guardianEmail" TEXT,
  ADD COLUMN IF NOT EXISTS "guardianName" TEXT,
  ADD COLUMN IF NOT EXISTS "guardianOccupation" TEXT,
  ADD COLUMN IF NOT EXISTS "guardianPhone" TEXT,
  ADD COLUMN IF NOT EXISTS "guardianRelationship" TEXT,
  ADD COLUMN IF NOT EXISTS "indexNumber" TEXT,
  ADD COLUMN IF NOT EXISTS "medium" TEXT,
  ADD COLUMN IF NOT EXISTS "phoneNumber" TEXT,
  ADD COLUMN IF NOT EXISTS "postalCode" TEXT,
  ADD COLUMN IF NOT EXISTS "province" TEXT;

ALTER TABLE "TeacherProfile"
  ADD COLUMN IF NOT EXISTS "dob" TEXT,
  ADD COLUMN IF NOT EXISTS "gender" TEXT;

CREATE TABLE IF NOT EXISTS "StudentLessonCompletion" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "studentId" TEXT NOT NULL REFERENCES "StudentProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "lessonId" TEXT NOT NULL,
  "courseId" TEXT,
  "completedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "StudentLessonCompletion_studentId_idx" ON "StudentLessonCompletion"("studentId");
CREATE UNIQUE INDEX IF NOT EXISTS "StudentLessonCompletion_studentId_lessonId_key" ON "StudentLessonCompletion"("studentId", "lessonId");

CREATE TABLE IF NOT EXISTS "ParentStudentLinkRequest" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "parentId" TEXT NOT NULL REFERENCES "ParentProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "studentId" TEXT NOT NULL REFERENCES "StudentProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX IF NOT EXISTS "ParentStudentLinkRequest_studentId_status_idx" ON "ParentStudentLinkRequest"("studentId", "status");
CREATE INDEX IF NOT EXISTS "ParentStudentLinkRequest_parentId_status_idx" ON "ParentStudentLinkRequest"("parentId", "status");
CREATE UNIQUE INDEX IF NOT EXISTS "ParentStudentLinkRequest_parentId_studentId_status_key" ON "ParentStudentLinkRequest"("parentId", "studentId", "status");

CREATE TABLE IF NOT EXISTS "AnnouncementRead" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "announcementId" TEXT NOT NULL REFERENCES "Announcement"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "readAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "AnnouncementRead_userId_idx" ON "AnnouncementRead"("userId");
CREATE UNIQUE INDEX IF NOT EXISTS "AnnouncementRead_announcementId_userId_key" ON "AnnouncementRead"("announcementId", "userId");

CREATE TABLE IF NOT EXISTS "SavedLibraryResource" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "resourceId" TEXT NOT NULL REFERENCES "LibraryResource"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "savedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "SavedLibraryResource_userId_idx" ON "SavedLibraryResource"("userId");
CREATE UNIQUE INDEX IF NOT EXISTS "SavedLibraryResource_userId_resourceId_key" ON "SavedLibraryResource"("userId", "resourceId");

CREATE TABLE IF NOT EXISTS "ChatMessage" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "senderId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "receiverId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "message" TEXT NOT NULL,
  "readAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX IF NOT EXISTS "ChatMessage_senderId_receiverId_createdAt_idx" ON "ChatMessage"("senderId", "receiverId", "createdAt");
CREATE INDEX IF NOT EXISTS "ChatMessage_receiverId_senderId_createdAt_idx" ON "ChatMessage"("receiverId", "senderId", "createdAt");
CREATE INDEX IF NOT EXISTS "ChatMessage_createdAt_idx" ON "ChatMessage"("createdAt");
CREATE INDEX IF NOT EXISTS "PackageSubscription_receiptNo_idx" ON "PackageSubscription"("receiptNo");
