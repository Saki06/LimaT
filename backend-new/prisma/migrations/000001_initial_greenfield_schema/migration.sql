-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('STUDENT', 'TEACHER', 'PARENT', 'ADMIN', 'SUPER_ADMIN');

-- CreateEnum
CREATE TYPE "TenantStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'SUSPENDED', 'TRIAL');

-- CreateEnum
CREATE TYPE "EventStatus" AS ENUM ('UPCOMING', 'LIVE', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "RegistrationStatus" AS ENUM ('PENDING', 'CONFIRMED', 'WAITLISTED', 'REJECTED');

-- CreateEnum
CREATE TYPE "BillingCycle" AS ENUM ('MONTHLY', 'QUARTERLY', 'YEARLY', 'ONE_TIME');

-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('ACTIVE', 'EXPIRED', 'CANCELLED', 'PENDING', 'REJECTED');

-- CreateEnum
CREATE TYPE "ReferralStatus" AS ENUM ('PENDING', 'VERIFIED', 'REJECTED');

-- CreateEnum
CREATE TYPE "ReferralOfferStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'EXPIRED');

-- CreateEnum
CREATE TYPE "ReferralAssignmentStatus" AS ENUM ('ASSIGNED', 'REDEEMED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'SUBMITTED', 'APPROVED', 'REJECTED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "TeamRole" AS ENUM ('CAPTAIN', 'VICE_CAPTAIN', 'PLAYER', 'COACH', 'SUPPORT_STAFF');

-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('REGISTRATION_CONFIRMATION', 'PAYMENT_STATUS_CHANGE', 'FIXTURE_SCHEDULE', 'MATCH_REMINDER', 'MATCH_RESULT', 'TEAM_ANNOUNCEMENT', 'SYSTEM_ALERT', 'GUARDIAN_LINK_REQUEST', 'SUBSCRIPTION_APPROVED', 'SUBSCRIPTION_REJECTED', 'ASSIGNMENT_GRADED', 'LIVE_CLASS_REMINDER');

-- CreateEnum
CREATE TYPE "LocationType" AS ENUM ('PROVINCE', 'DISTRICT');

-- CreateEnum
CREATE TYPE "MatchStatus" AS ENUM ('UPCOMING', 'LIVE', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "BracketType" AS ENUM ('KNOCKOUT', 'GROUP', 'ROUND_ROBIN', 'LEAGUE');

-- CreateEnum
CREATE TYPE "BracketPosition" AS ENUM ('WINNER_BRACKET', 'LOSER_BRACKET', 'GROUP_STAGE');

-- CreateEnum
CREATE TYPE "LiveClassStatus" AS ENUM ('SCHEDULED', 'LIVE', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "LiveMeetingPlatform" AS ENUM ('JITSI', 'GOOGLE_MEET', 'ZOOM', 'CUSTOM');

-- CreateEnum
CREATE TYPE "AssignmentStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "SubmissionStatus" AS ENUM ('NOT_SUBMITTED', 'SUBMITTED', 'MARKED', 'RESULT_RELEASED');

-- CreateEnum
CREATE TYPE "ResourceVisibility" AS ENUM ('PUBLIC', 'SUBSCRIBERS_ONLY');

-- CreateEnum
CREATE TYPE "ResourceType" AS ENUM ('PAST_PAPER', 'TUTE', 'BOOK', 'VIDEO', 'NOTES');

-- CreateEnum
CREATE TYPE "TenantType" AS ENUM ('PLATFORM_COMMON', 'SOLO_TUTOR');

-- CreateEnum
CREATE TYPE "TokenPurpose" AS ENUM ('EMAIL_VERIFY', 'ACCOUNT_ACTIVATION', 'PASSWORD_RESET');

-- CreateEnum
CREATE TYPE "LinkStatus" AS ENUM ('PENDING', 'ACTIVE', 'REJECTED', 'REVOKED');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('BANK_SLIP', 'PAYMENT_GATEWAY');

-- CreateEnum
CREATE TYPE "PaymentProvider" AS ENUM ('BANK_SLIP', 'PAYHERE', 'STRIPE');

-- CreateEnum
CREATE TYPE "PaymentTransactionStatus" AS ENUM ('INITIATED', 'PENDING_REVIEW', 'SUCCEEDED', 'FAILED', 'REFUNDED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "FileAssetCategory" AS ENUM ('PACKAGE_PAYMENT_EVIDENCE', 'SAAS_PAYMENT_EVIDENCE', 'SPORTS_PAYMENT_EVIDENCE', 'ASSIGNMENT_ATTACHMENT', 'ASSIGNMENT_SUBMISSION', 'LIBRARY_RESOURCE', 'LESSON_MATERIAL', 'PROFILE_AVATAR');

-- CreateEnum
CREATE TYPE "FileAssetEntityType" AS ENUM ('PACKAGE_SUBSCRIPTION', 'TENANT_SUBSCRIPTION', 'SPORTS_PAYMENT', 'ASSIGNMENT', 'ASSIGNMENT_SUBMISSION', 'LIBRARY_RESOURCE', 'LESSON', 'USER');

-- CreateEnum
CREATE TYPE "FileAssetStatus" AS ENUM ('PENDING', 'STAGED', 'AVAILABLE', 'DELETE_PENDING', 'DELETED');

-- CreateEnum
CREATE TYPE "QuizQuestionType" AS ENUM ('MCQ', 'MULTI_SELECT', 'TRUE_FALSE', 'SHORT_ANSWER', 'NUMERICAL');

-- CreateEnum
CREATE TYPE "NotificationChannel" AS ENUM ('EMAIL', 'SMS', 'PUSH', 'IN_APP');

-- CreateEnum
CREATE TYPE "DeliveryStatus" AS ENUM ('QUEUED', 'SENT', 'FAILED', 'DEAD_LETTER');

-- CreateEnum
CREATE TYPE "AuditAction" AS ENUM ('USER_DEACTIVATE', 'USER_ANONYMIZE', 'TENANT_SUSPEND', 'PAYMENT_APPROVE', 'PAYMENT_REJECT', 'ROLE_CHANGE', 'CONFIG_UPDATE');

-- CreateEnum
CREATE TYPE "LessonContentType" AS ENUM ('TEXT', 'VIDEO', 'PDF', 'LINK');

-- CreateEnum
CREATE TYPE "EnrollmentStatus" AS ENUM ('ACTIVE', 'EXPIRED', 'REVOKED');

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "tenant_id" UUID,
    "email" TEXT NOT NULL,
    "password_hash" TEXT,
    "google_id" TEXT,
    "first_name" TEXT NOT NULL,
    "last_name" TEXT NOT NULL,
    "avatar_url" TEXT,
    "role" "Role" NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "email_verified" BOOLEAN NOT NULL DEFAULT false,
    "must_change_password" BOOLEAN NOT NULL DEFAULT false,
    "token_version" INTEGER NOT NULL DEFAULT 0,
    "last_login_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),
    "anonymized_at" TIMESTAMPTZ(6),

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RefreshToken" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "family_id" UUID NOT NULL,
    "user_agent" TEXT,
    "ip_address" TEXT,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RefreshToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RevokedToken" (
    "id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "user_id" UUID,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RevokedToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmailVerificationToken" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "purpose" "TokenPurpose" NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "consumed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmailVerificationToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Tenant" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "type" "TenantType" NOT NULL DEFAULT 'SOLO_TUTOR',
    "status" "TenantStatus" NOT NULL DEFAULT 'ACTIVE',
    "plan" TEXT NOT NULL DEFAULT 'FREE',
    "contact_phone" TEXT,
    "address" TEXT,
    "branding_json" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "Tenant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TenantFeatureConfig" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "enable_bank_slip" BOOLEAN NOT NULL DEFAULT true,
    "enable_card_payment" BOOLEAN NOT NULL DEFAULT false,
    "enable_sports" BOOLEAN NOT NULL DEFAULT true,
    "enable_live_classes" BOOLEAN NOT NULL DEFAULT true,
    "enable_chat" BOOLEAN NOT NULL DEFAULT true,
    "max_students" INTEGER,
    "max_storage_mb" INTEGER,
    "updated_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "TenantFeatureConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TenantSubscription" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "plan_code" TEXT NOT NULL,
    "billing_cycle" "BillingCycle" NOT NULL,
    "status" "SubscriptionStatus" NOT NULL DEFAULT 'PENDING',
    "amount_lkr" DECIMAL(12,2) NOT NULL,
    "payment_method" "PaymentMethod" NOT NULL DEFAULT 'BANK_SLIP',
    "bank_ref_no" TEXT,
    "bank_name" TEXT,
    "bank_branch" TEXT,
    "deposited_at" TIMESTAMPTZ(6),
    "slip_file_asset_id" UUID,
    "reviewed_by_user_id" UUID,
    "reviewed_at" TIMESTAMPTZ(6),
    "review_notes" TEXT,
    "start_date" TIMESTAMPTZ(6) NOT NULL,
    "end_date" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "TenantSubscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SuperAdminProfile" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "title" TEXT,
    "avatar_file_asset_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "SuperAdminProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FileAsset" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "uploader_id" UUID,
    "category" "FileAssetCategory" NOT NULL,
    "entity_type" "FileAssetEntityType" NOT NULL,
    "entity_id" UUID NOT NULL,
    "storage_key" TEXT NOT NULL,
    "original_file_name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size_bytes" BIGINT NOT NULL,
    "sha256_checksum" TEXT,
    "status" "FileAssetStatus" NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "FileAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" UUID NOT NULL,
    "actor_user_id" UUID,
    "actor_role" "Role",
    "tenant_id" UUID,
    "action" "AuditAction" NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" UUID,
    "reason" TEXT,
    "before_json" JSONB,
    "after_json" JSONB,
    "metadata_json" JSONB,
    "request_id" TEXT,
    "ip_address" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id","created_at")
) PARTITION BY RANGE ("created_at");

-- Monthly Partitions for AuditLog (2026-12 through 2027-06 + DEFAULT safety partition)
CREATE TABLE "AuditLog_2026_12" PARTITION OF "AuditLog" FOR VALUES FROM ('2026-12-01 00:00:00+00') TO ('2027-01-01 00:00:00+00');
CREATE TABLE "AuditLog_2027_01" PARTITION OF "AuditLog" FOR VALUES FROM ('2027-01-01 00:00:00+00') TO ('2027-02-01 00:00:00+00');
CREATE TABLE "AuditLog_2027_02" PARTITION OF "AuditLog" FOR VALUES FROM ('2027-02-01 00:00:00+00') TO ('2027-03-01 00:00:00+00');
CREATE TABLE "AuditLog_2027_03" PARTITION OF "AuditLog" FOR VALUES FROM ('2027-03-01 00:00:00+00') TO ('2027-04-01 00:00:00+00');
CREATE TABLE "AuditLog_2027_04" PARTITION OF "AuditLog" FOR VALUES FROM ('2027-04-01 00:00:00+00') TO ('2027-05-01 00:00:00+00');
CREATE TABLE "AuditLog_2027_05" PARTITION OF "AuditLog" FOR VALUES FROM ('2027-05-01 00:00:00+00') TO ('2027-06-01 00:00:00+00');
CREATE TABLE "AuditLog_2027_06" PARTITION OF "AuditLog" FOR VALUES FROM ('2027-06-01 00:00:00+00') TO ('2027-07-01 00:00:00+00');
CREATE TABLE "AuditLog_default" PARTITION OF "AuditLog" DEFAULT;

-- CreateTable
CREATE TABLE "TeacherProfile" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "public_slug" TEXT NOT NULL,
    "employee_no" TEXT,
    "specialization" TEXT,
    "bio" TEXT,
    "district" TEXT,
    "mediums" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "qualifications" JSONB,
    "accreditations" JSONB,
    "social_links" JSONB,
    "rating" DECIMAL(3,2) NOT NULL DEFAULT 0,
    "experience_years" INTEGER NOT NULL DEFAULT 0,
    "is_verified" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "TeacherProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Package" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "teacher_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "subject" TEXT,
    "grade_level" TEXT,
    "price_lkr" DECIMAL(12,2) NOT NULL,
    "billing_cycle" "BillingCycle" NOT NULL,
    "duration_days" INTEGER NOT NULL DEFAULT 30,
    "is_published" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "Package_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PackageCourse" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "package_id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PackageCourse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PackageSubscription" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "package_id" UUID NOT NULL,
    "submitted_by_user_id" UUID NOT NULL,
    "status" "SubscriptionStatus" NOT NULL DEFAULT 'PENDING',
    "paid_amount_lkr" DECIMAL(12,2) NOT NULL,
    "payment_method" "PaymentMethod" NOT NULL DEFAULT 'BANK_SLIP',
    "bank_ref_no" TEXT,
    "bank_name" TEXT,
    "bank_branch" TEXT,
    "deposited_at" TIMESTAMPTZ(6),
    "slip_file_asset_id" UUID,
    "receipt_no" TEXT,
    "payment_notes" TEXT,
    "approved_by_user_id" UUID,
    "approved_at" TIMESTAMPTZ(6),
    "start_date" TIMESTAMPTZ(6) NOT NULL,
    "end_date" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "PackageSubscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentTransaction" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "package_subscription_id" UUID,
    "tenant_subscription_id" UUID,
    "sports_payment_id" UUID,
    "provider" "PaymentProvider" NOT NULL,
    "provider_order_id" TEXT,
    "provider_payment_id" TEXT,
    "amount_lkr" DECIMAL(12,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'LKR',
    "status" "PaymentTransactionStatus" NOT NULL DEFAULT 'INITIATED',
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "PaymentTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentWebhookEvent" (
    "id" UUID NOT NULL,
    "provider" "PaymentProvider" NOT NULL,
    "provider_event_id" TEXT NOT NULL,
    "event_type" TEXT NOT NULL,
    "payload_json" JSONB NOT NULL,
    "signature_valid" BOOLEAN NOT NULL,
    "processed_at" TIMESTAMPTZ(6),
    "processing_error" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentWebhookEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Course" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "teacher_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "subject" TEXT,
    "grade_level" TEXT,
    "medium" TEXT,
    "is_published" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "Course_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CourseModule" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "order_index" INTEGER NOT NULL,
    "is_published" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "CourseModule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Lesson" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "module_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "content_type" "LessonContentType" NOT NULL,
    "content_body" TEXT,
    "video_url" TEXT,
    "file_asset_id" UUID,
    "duration_minutes" INTEGER,
    "order_index" INTEGER NOT NULL,
    "is_free_preview" BOOLEAN NOT NULL DEFAULT false,
    "is_published" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "Lesson_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Enrollment" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "latest_package_subscription_id" UUID,
    "status" "EnrollmentStatus" NOT NULL DEFAULT 'ACTIVE',
    "enrolled_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "Enrollment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudentProfile" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "student_id_no" TEXT NOT NULL,
    "referral_code" TEXT NOT NULL,
    "phone_number" TEXT,
    "grade_level" TEXT,
    "section" TEXT,
    "medium" TEXT,
    "district" TEXT,
    "dob" DATE,
    "gender" TEXT,
    "address" TEXT,
    "bio" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "StudentProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudentLessonCompletion" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "lesson_id" UUID NOT NULL,
    "completed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "StudentLessonCompletion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ParentProfile" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "phone_number" TEXT,
    "dob" DATE,
    "gender" TEXT,
    "medium" TEXT,
    "address" TEXT,
    "bio" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "ParentProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ParentStudentLink" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "parent_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "status" "LinkStatus" NOT NULL DEFAULT 'PENDING',
    "requested_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "responded_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),
    "revoked_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "ParentStudentLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Assignment" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "teacher_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "topic_name" TEXT,
    "subject_name" TEXT,
    "max_marks" INTEGER NOT NULL DEFAULT 100,
    "due_date" TIMESTAMPTZ(6) NOT NULL,
    "status" "AssignmentStatus" NOT NULL DEFAULT 'DRAFT',
    "attachment_file_asset_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "Assignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssignmentSubmission" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "assignment_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "text_content" TEXT,
    "submission_file_asset_id" UUID,
    "status" "SubmissionStatus" NOT NULL DEFAULT 'NOT_SUBMITTED',
    "marks_obtained" DECIMAL(6,2),
    "teacher_feedback" TEXT,
    "submitted_at" TIMESTAMPTZ(6),
    "marked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "AssignmentSubmission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Quiz" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "teacher_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "topic_name" TEXT,
    "duration_minutes" INTEGER NOT NULL DEFAULT 30,
    "max_attempts" INTEGER DEFAULT 1,
    "max_marks" INTEGER NOT NULL DEFAULT 100,
    "due_date" TIMESTAMPTZ(6),
    "status" "AssignmentStatus" NOT NULL DEFAULT 'DRAFT',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "Quiz_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuizQuestion" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "quiz_id" UUID NOT NULL,
    "order_index" INTEGER NOT NULL,
    "question_type" "QuizQuestionType" NOT NULL,
    "prompt" TEXT NOT NULL,
    "options_json" JSONB,
    "marks" INTEGER NOT NULL DEFAULT 10,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "QuizQuestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuizQuestionAnswer" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "question_id" UUID NOT NULL,
    "correct_answer_json" JSONB NOT NULL,
    "explanation" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "QuizQuestionAnswer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuizAttempt" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "quiz_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "attempt_number" INTEGER NOT NULL,
    "answers_json" JSONB NOT NULL,
    "score" DECIMAL(6,2) NOT NULL,
    "max_score" DECIMAL(6,2) NOT NULL,
    "percentage" DECIMAL(5,2) NOT NULL,
    "grade" TEXT NOT NULL,
    "time_spent_seconds" INTEGER NOT NULL DEFAULT 0,
    "submitted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "QuizAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LiveClassSession" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "teacher_id" UUID NOT NULL,
    "course_id" UUID,
    "package_id" UUID,
    "title" TEXT NOT NULL,
    "subject" TEXT,
    "platform" "LiveMeetingPlatform" NOT NULL,
    "meeting_url" TEXT NOT NULL,
    "meeting_id" TEXT,
    "passcode" TEXT,
    "recording_url" TEXT,
    "start_time" TIMESTAMPTZ(6) NOT NULL,
    "end_time" TIMESTAMPTZ(6) NOT NULL,
    "status" "LiveClassStatus" NOT NULL DEFAULT 'SCHEDULED',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "LiveClassSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LiveClassAttendance" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "joined_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "left_at" TIMESTAMPTZ(6),
    "duration_seconds" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "LiveClassAttendance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LibraryResource" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "teacher_id" UUID NOT NULL,
    "package_id" UUID,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "resource_type" "ResourceType" NOT NULL,
    "visibility" "ResourceVisibility" NOT NULL DEFAULT 'SUBSCRIBERS_ONLY',
    "file_asset_id" UUID,
    "view_count" INTEGER NOT NULL DEFAULT 0,
    "download_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "LibraryResource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SavedLibraryResource" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "resource_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SavedLibraryResource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Announcement" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "author_user_id" UUID,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "priority" TEXT NOT NULL DEFAULT 'NORMAL',
    "target_audience" TEXT NOT NULL DEFAULT 'ALL',
    "is_pinned" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "Announcement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnnouncementRead" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "announcement_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "read_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AnnouncementRead_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChatMessage" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "sender_id" UUID NOT NULL,
    "receiver_id" UUID NOT NULL,
    "content" TEXT NOT NULL,
    "read_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "ChatMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "recipient_id" UUID NOT NULL,
    "type" "NotificationType" NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "entity_type" TEXT,
    "entity_id" UUID,
    "is_read" BOOLEAN NOT NULL DEFAULT false,
    "read_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationChannelConfig" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "provider" TEXT NOT NULL,
    "encrypted_config" TEXT NOT NULL,
    "key_version" TEXT NOT NULL,
    "is_enabled" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "NotificationChannelConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationTemplate" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "subject" TEXT,
    "body_template" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "NotificationTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationDispatch" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "notification_id" UUID,
    "channel" "NotificationChannel" NOT NULL,
    "recipient" TEXT NOT NULL,
    "status" "DeliveryStatus" NOT NULL DEFAULT 'QUEUED',
    "retry_count" INTEGER NOT NULL DEFAULT 0,
    "max_retries" INTEGER NOT NULL DEFAULT 5,
    "next_retry_at" TIMESTAMPTZ(6),
    "last_error" TEXT,
    "sent_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "NotificationDispatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationDeliveryAttempt" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "dispatch_id" UUID NOT NULL,
    "attempt_number" INTEGER NOT NULL,
    "provider" TEXT NOT NULL,
    "provider_message_id" TEXT,
    "succeeded" BOOLEAN NOT NULL,
    "http_status" INTEGER,
    "error_message" TEXT,
    "attempted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NotificationDeliveryAttempt_pkey" PRIMARY KEY ("id","attempted_at")
) PARTITION BY RANGE ("attempted_at");

-- Monthly Partitions for NotificationDeliveryAttempt (2026-12 through 2027-06 + DEFAULT safety partition)
CREATE TABLE "NotificationDeliveryAttempt_2026_12" PARTITION OF "NotificationDeliveryAttempt" FOR VALUES FROM ('2026-12-01 00:00:00+00') TO ('2027-01-01 00:00:00+00');
CREATE TABLE "NotificationDeliveryAttempt_2027_01" PARTITION OF "NotificationDeliveryAttempt" FOR VALUES FROM ('2027-01-01 00:00:00+00') TO ('2027-02-01 00:00:00+00');
CREATE TABLE "NotificationDeliveryAttempt_2027_02" PARTITION OF "NotificationDeliveryAttempt" FOR VALUES FROM ('2027-02-01 00:00:00+00') TO ('2027-03-01 00:00:00+00');
CREATE TABLE "NotificationDeliveryAttempt_2027_03" PARTITION OF "NotificationDeliveryAttempt" FOR VALUES FROM ('2027-03-01 00:00:00+00') TO ('2027-04-01 00:00:00+00');
CREATE TABLE "NotificationDeliveryAttempt_2027_04" PARTITION OF "NotificationDeliveryAttempt" FOR VALUES FROM ('2027-04-01 00:00:00+00') TO ('2027-05-01 00:00:00+00');
CREATE TABLE "NotificationDeliveryAttempt_2027_05" PARTITION OF "NotificationDeliveryAttempt" FOR VALUES FROM ('2027-05-01 00:00:00+00') TO ('2027-06-01 00:00:00+00');
CREATE TABLE "NotificationDeliveryAttempt_2027_06" PARTITION OF "NotificationDeliveryAttempt" FOR VALUES FROM ('2027-06-01 00:00:00+00') TO ('2027-07-01 00:00:00+00');
CREATE TABLE "NotificationDeliveryAttempt_default" PARTITION OF "NotificationDeliveryAttempt" DEFAULT;

-- CreateTable
CREATE TABLE "ReferralSettings" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "referral_program_enabled" BOOLEAN NOT NULL DEFAULT true,
    "reward_threshold" INTEGER NOT NULL DEFAULT 10,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "ReferralSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudentReferral" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "referrer_student_id" UUID NOT NULL,
    "referred_student_id" UUID NOT NULL,
    "status" "ReferralStatus" NOT NULL DEFAULT 'PENDING',
    "verified_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "StudentReferral_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReferralOffer" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "status" "ReferralOfferStatus" NOT NULL DEFAULT 'ACTIVE',
    "valid_until" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "ReferralOffer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReferralOfferAssignment" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "offer_id" UUID NOT NULL,
    "status" "ReferralAssignmentStatus" NOT NULL DEFAULT 'ASSIGNED',
    "assigned_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "redeemed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "ReferralOfferAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SportsLocation" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "type" "LocationType" NOT NULL,
    "parent_location_id" UUID,
    "order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "SportsLocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SportsEvent" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "discipline_id" UUID,
    "title" TEXT NOT NULL,
    "sport_type" TEXT NOT NULL,
    "age_category" TEXT,
    "gender" TEXT,
    "fee_lkr" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "max_participants" INTEGER,
    "description" TEXT,
    "is_team_sport" BOOLEAN NOT NULL DEFAULT false,
    "venue" TEXT NOT NULL,
    "start_date" TIMESTAMPTZ(6) NOT NULL,
    "end_date" TIMESTAMPTZ(6),
    "status" "EventStatus" NOT NULL DEFAULT 'UPCOMING',
    "registration_open_date" TIMESTAMPTZ(6),
    "registration_close_date" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "SportsEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SportsDiscipline" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "icon_name" TEXT NOT NULL DEFAULT 'Trophy',
    "is_team_sport" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "SportsDiscipline_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SportsRegistration" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "jersey_number" INTEGER,
    "role_in_team" TEXT,
    "status" "RegistrationStatus" NOT NULL DEFAULT 'PENDING',
    "notes" TEXT,
    "registration_number" TEXT,
    "athlete_details" JSONB,
    "payment_status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "total_amount_lkr" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "event_fee_lkr" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "SportsRegistration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SportsTeam" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "sport_name" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "coach_name" TEXT NOT NULL DEFAULT '',
    "coach_id" UUID,
    "training_schedule" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'active',
    "players_count" INTEGER NOT NULL DEFAULT 0,
    "players" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "SportsTeam_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SportsTournament" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "sport_name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "start_date" TIMESTAMPTZ(6) NOT NULL,
    "end_date" TIMESTAMPTZ(6) NOT NULL,
    "venue" TEXT NOT NULL,
    "organizer" TEXT NOT NULL,
    "teams_count" INTEGER NOT NULL DEFAULT 0,
    "participating_teams" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" TEXT NOT NULL DEFAULT 'upcoming',
    "trophy_title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "rules" TEXT,
    "current_round" TEXT,
    "champion" TEXT,
    "runner_up" TEXT,
    "win_points" INTEGER NOT NULL DEFAULT 2,
    "draw_points" INTEGER NOT NULL DEFAULT 1,
    "loss_points" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "SportsTournament_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SportsFixture" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "tournament_id" UUID,
    "sport_name" TEXT NOT NULL,
    "home_team" TEXT NOT NULL,
    "away_team" TEXT NOT NULL,
    "home_team_id" UUID,
    "away_team_id" UUID,
    "home_district" TEXT,
    "away_district" TEXT,
    "competition_name" TEXT NOT NULL,
    "round_name" TEXT,
    "start_time" TIMESTAMPTZ(6) NOT NULL,
    "venue" TEXT NOT NULL,
    "status" "MatchStatus" NOT NULL DEFAULT 'UPCOMING',
    "home_score" TEXT,
    "away_score" TEXT,
    "outcome" TEXT,
    "recorded_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "SportsFixture_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SportsRegistrationPayment" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "registration_id" UUID NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'LKR',
    "payment_method" "PaymentMethod" NOT NULL DEFAULT 'BANK_SLIP',
    "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "slip_file_asset_id" UUID,
    "receipt_number" TEXT,
    "bank_ref_no" TEXT,
    "notes" TEXT,
    "submitted_at" TIMESTAMPTZ(6),
    "approved_at" TIMESTAMPTZ(6),
    "approved_by" UUID,
    "rejected_at" TIMESTAMPTZ(6),
    "rejected_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "SportsRegistrationPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SportsTeamMember" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "team_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "TeamRole" NOT NULL DEFAULT 'PLAYER',
    "jersey_number" INTEGER,
    "joined_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "left_at" TIMESTAMPTZ(6),
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "SportsTeamMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SportsTeamInvitation" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "team_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "invite_code" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "responded_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "SportsTeamInvitation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AthleteProfile" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "date_of_birth" DATE,
    "gender" TEXT,
    "school_name" TEXT,
    "province" TEXT,
    "district" TEXT,
    "height_cm" DECIMAL(5,2),
    "weight_kg" DECIMAL(5,2),
    "blood_type" TEXT,
    "emergency_contact" TEXT,
    "achievements" JSONB DEFAULT '[]',
    "participation_history" JSONB DEFAULT '[]',
    "sports_interests" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "is_team_interested" BOOLEAN NOT NULL DEFAULT false,
    "bio" TEXT,
    "profile_image_url" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "AthleteProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TournamentBracket" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "tournament_id" UUID NOT NULL,
    "type" "BracketType" NOT NULL,
    "stage" INTEGER NOT NULL DEFAULT 1,
    "stage_name" TEXT NOT NULL DEFAULT 'Round 1',
    "match_count" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "TournamentBracket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BracketMatch" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "bracket_id" UUID NOT NULL,
    "fixture_id" UUID,
    "match_number" INTEGER NOT NULL,
    "team1_id" UUID,
    "team1_name" TEXT,
    "team1_score" INTEGER,
    "team2_id" UUID,
    "team2_name" TEXT,
    "team2_score" INTEGER,
    "winner_id" UUID,
    "winner_name" TEXT,
    "position" "BracketPosition" NOT NULL DEFAULT 'WINNER_BRACKET',
    "status" "MatchStatus" NOT NULL DEFAULT 'UPCOMING',
    "scheduled_at" TIMESTAMPTZ(6),
    "venue" TEXT,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "BracketMatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LiveMatchUpdate" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "fixture_id" UUID NOT NULL,
    "home_score" INTEGER NOT NULL,
    "away_score" INTEGER NOT NULL,
    "period" INTEGER NOT NULL DEFAULT 1,
    "period_time" TEXT,
    "event" TEXT,
    "player_name" TEXT,
    "team_id" UUID,
    "update_time" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LiveMatchUpdate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_google_id_key" ON "User"("google_id");

-- CreateIndex
CREATE INDEX "User_tenant_id_role_is_active_idx" ON "User"("tenant_id", "role", "is_active");

-- CreateIndex
CREATE INDEX "User_deleted_at_anonymized_at_idx" ON "User"("deleted_at", "anonymized_at");

-- CreateIndex
CREATE UNIQUE INDEX "RefreshToken_token_hash_key" ON "RefreshToken"("token_hash");

-- CreateIndex
CREATE INDEX "RefreshToken_user_id_revoked_at_expires_at_idx" ON "RefreshToken"("user_id", "revoked_at", "expires_at");

-- CreateIndex
CREATE INDEX "RefreshToken_family_id_idx" ON "RefreshToken"("family_id");

-- CreateIndex
CREATE UNIQUE INDEX "RevokedToken_token_hash_key" ON "RevokedToken"("token_hash");

-- CreateIndex
CREATE INDEX "RevokedToken_expires_at_idx" ON "RevokedToken"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "EmailVerificationToken_token_hash_key" ON "EmailVerificationToken"("token_hash");

-- CreateIndex
CREATE INDEX "EmailVerificationToken_user_id_purpose_expires_at_idx" ON "EmailVerificationToken"("user_id", "purpose", "expires_at");

-- CreateIndex
CREATE INDEX "EmailVerificationToken_tenant_id_idx" ON "EmailVerificationToken"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "Tenant_slug_key" ON "Tenant"("slug");

-- CreateIndex
CREATE INDEX "Tenant_type_status_idx" ON "Tenant"("type", "status");

-- CreateIndex
CREATE UNIQUE INDEX "TenantFeatureConfig_tenant_id_key" ON "TenantFeatureConfig"("tenant_id");

-- CreateIndex
CREATE INDEX "TenantSubscription_tenant_id_status_created_at_idx" ON "TenantSubscription"("tenant_id", "status", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "SuperAdminProfile_user_id_key" ON "SuperAdminProfile"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "FileAsset_storage_key_key" ON "FileAsset"("storage_key");

-- CreateIndex
CREATE INDEX "FileAsset_status_updated_at_idx" ON "FileAsset"("status", "updated_at");

-- CreateIndex
CREATE INDEX "FileAsset_tenant_id_entity_type_entity_id_idx" ON "FileAsset"("tenant_id", "entity_type", "entity_id");

-- CreateIndex
CREATE UNIQUE INDEX "FileAsset_id_tenant_id_key" ON "FileAsset"("id", "tenant_id");

-- CreateIndex
CREATE INDEX "AuditLog_tenant_id_created_at_idx" ON "AuditLog"("tenant_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "AuditLog_actor_user_id_created_at_idx" ON "AuditLog"("actor_user_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "AuditLog_entity_type_entity_id_idx" ON "AuditLog"("entity_type", "entity_id");

-- CreateIndex
CREATE UNIQUE INDEX "TeacherProfile_user_id_key" ON "TeacherProfile"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "TeacherProfile_public_slug_key" ON "TeacherProfile"("public_slug");

-- CreateIndex
CREATE INDEX "TeacherProfile_district_specialization_idx" ON "TeacherProfile"("district", "specialization");

-- CreateIndex
CREATE INDEX "TeacherProfile_rating_idx" ON "TeacherProfile"("rating" DESC);

-- CreateIndex
CREATE INDEX "TeacherProfile_tenant_id_idx" ON "TeacherProfile"("tenant_id");

-- CreateIndex
CREATE INDEX "Package_tenant_id_is_published_idx" ON "Package"("tenant_id", "is_published");

-- CreateIndex
CREATE INDEX "Package_teacher_id_is_published_idx" ON "Package"("teacher_id", "is_published");

-- CreateIndex
CREATE INDEX "PackageCourse_tenant_id_idx" ON "PackageCourse"("tenant_id");

-- CreateIndex
CREATE INDEX "PackageCourse_course_id_idx" ON "PackageCourse"("course_id");

-- CreateIndex
CREATE UNIQUE INDEX "PackageCourse_package_id_course_id_key" ON "PackageCourse"("package_id", "course_id");

-- CreateIndex
CREATE INDEX "PackageSubscription_student_id_status_end_date_idx" ON "PackageSubscription"("student_id", "status", "end_date");

-- CreateIndex
CREATE INDEX "PackageSubscription_tenant_id_status_created_at_idx" ON "PackageSubscription"("tenant_id", "status", "created_at" DESC);

-- CreateIndex
CREATE INDEX "PackageSubscription_package_id_status_idx" ON "PackageSubscription"("package_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentTransaction_provider_order_id_key" ON "PaymentTransaction"("provider_order_id");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentTransaction_provider_payment_id_key" ON "PaymentTransaction"("provider_payment_id");

-- CreateIndex
CREATE INDEX "PaymentTransaction_tenant_id_status_created_at_idx" ON "PaymentTransaction"("tenant_id", "status", "created_at" DESC);

-- CreateIndex
CREATE INDEX "PaymentTransaction_package_subscription_id_idx" ON "PaymentTransaction"("package_subscription_id");

-- CreateIndex
CREATE INDEX "PaymentTransaction_tenant_subscription_id_idx" ON "PaymentTransaction"("tenant_subscription_id");

-- CreateIndex
CREATE INDEX "PaymentTransaction_sports_payment_id_idx" ON "PaymentTransaction"("sports_payment_id");

-- CreateIndex
CREATE INDEX "PaymentWebhookEvent_processed_at_created_at_idx" ON "PaymentWebhookEvent"("processed_at", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentWebhookEvent_provider_provider_event_id_key" ON "PaymentWebhookEvent"("provider", "provider_event_id");

-- CreateIndex
CREATE INDEX "Course_tenant_id_is_published_idx" ON "Course"("tenant_id", "is_published");

-- CreateIndex
CREATE INDEX "Course_teacher_id_idx" ON "Course"("teacher_id");

-- CreateIndex
CREATE UNIQUE INDEX "Course_tenant_id_slug_key" ON "Course"("tenant_id", "slug");

-- CreateIndex
CREATE INDEX "CourseModule_course_id_is_published_idx" ON "CourseModule"("course_id", "is_published");

-- CreateIndex
CREATE INDEX "CourseModule_tenant_id_idx" ON "CourseModule"("tenant_id");

-- CreateIndex
CREATE INDEX "Lesson_course_id_module_id_is_published_idx" ON "Lesson"("course_id", "module_id", "is_published");

-- CreateIndex
CREATE INDEX "Lesson_tenant_id_idx" ON "Lesson"("tenant_id");

-- CreateIndex
CREATE INDEX "Enrollment_student_id_status_expires_at_idx" ON "Enrollment"("student_id", "status", "expires_at");

-- CreateIndex
CREATE INDEX "Enrollment_course_id_enrolled_at_idx" ON "Enrollment"("course_id", "enrolled_at" DESC);

-- CreateIndex
CREATE INDEX "Enrollment_tenant_id_student_id_idx" ON "Enrollment"("tenant_id", "student_id");

-- CreateIndex
CREATE UNIQUE INDEX "Enrollment_course_id_student_id_key" ON "Enrollment"("course_id", "student_id");

-- CreateIndex
CREATE UNIQUE INDEX "StudentProfile_user_id_key" ON "StudentProfile"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "StudentProfile_student_id_no_key" ON "StudentProfile"("student_id_no");

-- CreateIndex
CREATE UNIQUE INDEX "StudentProfile_referral_code_key" ON "StudentProfile"("referral_code");

-- CreateIndex
CREATE INDEX "StudentProfile_tenant_id_grade_level_idx" ON "StudentProfile"("tenant_id", "grade_level");

-- CreateIndex
CREATE INDEX "StudentProfile_district_idx" ON "StudentProfile"("district");

-- CreateIndex
CREATE INDEX "StudentLessonCompletion_student_id_course_id_idx" ON "StudentLessonCompletion"("student_id", "course_id");

-- CreateIndex
CREATE INDEX "StudentLessonCompletion_tenant_id_idx" ON "StudentLessonCompletion"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "StudentLessonCompletion_student_id_course_id_lesson_id_key" ON "StudentLessonCompletion"("student_id", "course_id", "lesson_id");

-- CreateIndex
CREATE UNIQUE INDEX "ParentProfile_user_id_key" ON "ParentProfile"("user_id");

-- CreateIndex
CREATE INDEX "ParentProfile_tenant_id_idx" ON "ParentProfile"("tenant_id");

-- CreateIndex
CREATE INDEX "ParentStudentLink_student_id_status_idx" ON "ParentStudentLink"("student_id", "status");

-- CreateIndex
CREATE INDEX "ParentStudentLink_tenant_id_status_idx" ON "ParentStudentLink"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "ParentStudentLink_parent_id_status_idx" ON "ParentStudentLink"("parent_id", "status");

-- CreateIndex
CREATE INDEX "Assignment_tenant_id_course_id_status_due_date_idx" ON "Assignment"("tenant_id", "course_id", "status", "due_date");

-- CreateIndex
CREATE INDEX "AssignmentSubmission_student_id_status_idx" ON "AssignmentSubmission"("student_id", "status");

-- CreateIndex
CREATE INDEX "AssignmentSubmission_assignment_id_status_submitted_at_idx" ON "AssignmentSubmission"("assignment_id", "status", "submitted_at" DESC);

-- CreateIndex
CREATE INDEX "AssignmentSubmission_tenant_id_idx" ON "AssignmentSubmission"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "AssignmentSubmission_assignment_id_student_id_key" ON "AssignmentSubmission"("assignment_id", "student_id");

-- CreateIndex
CREATE INDEX "Quiz_tenant_id_course_id_status_idx" ON "Quiz"("tenant_id", "course_id", "status");

-- CreateIndex
CREATE INDEX "QuizQuestion_quiz_id_order_index_idx" ON "QuizQuestion"("quiz_id", "order_index");

-- CreateIndex
CREATE INDEX "QuizQuestion_tenant_id_idx" ON "QuizQuestion"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "QuizQuestionAnswer_question_id_key" ON "QuizQuestionAnswer"("question_id");

-- CreateIndex
CREATE INDEX "QuizQuestionAnswer_tenant_id_idx" ON "QuizQuestionAnswer"("tenant_id");

-- CreateIndex
CREATE INDEX "QuizAttempt_student_id_quiz_id_idx" ON "QuizAttempt"("student_id", "quiz_id");

-- CreateIndex
CREATE INDEX "QuizAttempt_quiz_id_submitted_at_idx" ON "QuizAttempt"("quiz_id", "submitted_at" DESC);

-- CreateIndex
CREATE INDEX "QuizAttempt_tenant_id_idx" ON "QuizAttempt"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "QuizAttempt_quiz_id_student_id_attempt_number_key" ON "QuizAttempt"("quiz_id", "student_id", "attempt_number");

-- CreateIndex
CREATE INDEX "LiveClassSession_tenant_id_status_start_time_idx" ON "LiveClassSession"("tenant_id", "status", "start_time");

-- CreateIndex
CREATE INDEX "LiveClassSession_teacher_id_start_time_idx" ON "LiveClassSession"("teacher_id", "start_time");

-- CreateIndex
CREATE INDEX "LiveClassSession_course_id_start_time_idx" ON "LiveClassSession"("course_id", "start_time");

-- CreateIndex
CREATE INDEX "LiveClassAttendance_tenant_id_student_id_idx" ON "LiveClassAttendance"("tenant_id", "student_id");

-- CreateIndex
CREATE UNIQUE INDEX "LiveClassAttendance_session_id_student_id_key" ON "LiveClassAttendance"("session_id", "student_id");

-- CreateIndex
CREATE INDEX "LibraryResource_tenant_id_visibility_resource_type_idx" ON "LibraryResource"("tenant_id", "visibility", "resource_type");

-- CreateIndex
CREATE INDEX "LibraryResource_package_id_idx" ON "LibraryResource"("package_id");

-- CreateIndex
CREATE INDEX "SavedLibraryResource_tenant_id_user_id_idx" ON "SavedLibraryResource"("tenant_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "SavedLibraryResource_user_id_resource_id_key" ON "SavedLibraryResource"("user_id", "resource_id");

-- CreateIndex
CREATE INDEX "Announcement_tenant_id_is_pinned_created_at_idx" ON "Announcement"("tenant_id", "is_pinned", "created_at" DESC);

-- CreateIndex
CREATE INDEX "AnnouncementRead_tenant_id_user_id_idx" ON "AnnouncementRead"("tenant_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "AnnouncementRead_announcement_id_user_id_key" ON "AnnouncementRead"("announcement_id", "user_id");

-- CreateIndex
CREATE INDEX "ChatMessage_tenant_id_sender_id_receiver_id_created_at_idx" ON "ChatMessage"("tenant_id", "sender_id", "receiver_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "ChatMessage_receiver_id_read_at_idx" ON "ChatMessage"("receiver_id", "read_at");

-- CreateIndex
CREATE INDEX "Notification_recipient_id_is_read_created_at_idx" ON "Notification"("recipient_id", "is_read", "created_at" DESC);

-- CreateIndex
CREATE INDEX "Notification_tenant_id_idx" ON "Notification"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "NotificationChannelConfig_tenant_id_channel_key" ON "NotificationChannelConfig"("tenant_id", "channel");

-- CreateIndex
CREATE UNIQUE INDEX "NotificationTemplate_tenant_id_name_key" ON "NotificationTemplate"("tenant_id", "name");

-- CreateIndex
CREATE INDEX "NotificationDispatch_status_next_retry_at_idx" ON "NotificationDispatch"("status", "next_retry_at");

-- CreateIndex
CREATE INDEX "NotificationDispatch_tenant_id_created_at_idx" ON "NotificationDispatch"("tenant_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "NotificationDeliveryAttempt_dispatch_id_attempt_number_idx" ON "NotificationDeliveryAttempt"("dispatch_id", "attempt_number");

-- CreateIndex
CREATE INDEX "NotificationDeliveryAttempt_tenant_id_idx" ON "NotificationDeliveryAttempt"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "ReferralSettings_tenant_id_key" ON "ReferralSettings"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "StudentReferral_referred_student_id_key" ON "StudentReferral"("referred_student_id");

-- CreateIndex
CREATE INDEX "StudentReferral_tenant_id_status_idx" ON "StudentReferral"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "StudentReferral_referrer_student_id_status_idx" ON "StudentReferral"("referrer_student_id", "status");

-- CreateIndex
CREATE INDEX "ReferralOffer_tenant_id_status_idx" ON "ReferralOffer"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "ReferralOfferAssignment_tenant_id_status_idx" ON "ReferralOfferAssignment"("tenant_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ReferralOfferAssignment_student_id_offer_id_key" ON "ReferralOfferAssignment"("student_id", "offer_id");

-- CreateIndex
CREATE INDEX "SportsLocation_type_parent_location_id_idx" ON "SportsLocation"("type", "parent_location_id");

-- CreateIndex
CREATE INDEX "SportsLocation_type_is_active_idx" ON "SportsLocation"("type", "is_active");

-- CreateIndex
CREATE INDEX "SportsEvent_tenant_id_status_idx" ON "SportsEvent"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "SportsEvent_registration_close_date_idx" ON "SportsEvent"("registration_close_date");

-- CreateIndex
CREATE UNIQUE INDEX "SportsDiscipline_tenant_id_name_key" ON "SportsDiscipline"("tenant_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "SportsRegistration_registration_number_key" ON "SportsRegistration"("registration_number");

-- CreateIndex
CREATE INDEX "SportsRegistration_event_id_payment_status_idx" ON "SportsRegistration"("event_id", "payment_status");

-- CreateIndex
CREATE INDEX "SportsRegistration_tenant_id_user_id_idx" ON "SportsRegistration"("tenant_id", "user_id");

-- CreateIndex
CREATE INDEX "SportsRegistration_event_id_status_idx" ON "SportsRegistration"("event_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "SportsRegistration_event_id_user_id_key" ON "SportsRegistration"("event_id", "user_id");

-- CreateIndex
CREATE INDEX "SportsTeam_tenant_id_sport_name_idx" ON "SportsTeam"("tenant_id", "sport_name");

-- CreateIndex
CREATE INDEX "SportsTeam_coach_id_idx" ON "SportsTeam"("coach_id");

-- CreateIndex
CREATE INDEX "SportsTournament_tenant_id_sport_name_status_idx" ON "SportsTournament"("tenant_id", "sport_name", "status");

-- CreateIndex
CREATE INDEX "SportsFixture_start_time_status_idx" ON "SportsFixture"("start_time", "status");

-- CreateIndex
CREATE INDEX "SportsFixture_tenant_id_sport_name_start_time_idx" ON "SportsFixture"("tenant_id", "sport_name", "start_time");

-- CreateIndex
CREATE INDEX "SportsFixture_tenant_id_competition_name_status_idx" ON "SportsFixture"("tenant_id", "competition_name", "status");

-- CreateIndex
CREATE INDEX "SportsFixture_tournament_id_idx" ON "SportsFixture"("tournament_id");

-- CreateIndex
CREATE INDEX "SportsFixture_home_team_id_idx" ON "SportsFixture"("home_team_id");

-- CreateIndex
CREATE INDEX "SportsFixture_away_team_id_idx" ON "SportsFixture"("away_team_id");

-- CreateIndex
CREATE UNIQUE INDEX "SportsRegistrationPayment_receipt_number_key" ON "SportsRegistrationPayment"("receipt_number");

-- CreateIndex
CREATE INDEX "SportsRegistrationPayment_registration_id_status_idx" ON "SportsRegistrationPayment"("registration_id", "status");

-- CreateIndex
CREATE INDEX "SportsRegistrationPayment_tenant_id_status_idx" ON "SportsRegistrationPayment"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "SportsRegistrationPayment_created_at_idx" ON "SportsRegistrationPayment"("created_at");

-- CreateIndex
CREATE INDEX "SportsTeamMember_tenant_id_team_id_idx" ON "SportsTeamMember"("tenant_id", "team_id");

-- CreateIndex
CREATE INDEX "SportsTeamMember_user_id_idx" ON "SportsTeamMember"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "SportsTeamMember_team_id_user_id_key" ON "SportsTeamMember"("team_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "SportsTeamInvitation_invite_code_key" ON "SportsTeamInvitation"("invite_code");

-- CreateIndex
CREATE INDEX "SportsTeamInvitation_tenant_id_status_idx" ON "SportsTeamInvitation"("tenant_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "SportsTeamInvitation_team_id_user_id_key" ON "SportsTeamInvitation"("team_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "AthleteProfile_user_id_key" ON "AthleteProfile"("user_id");

-- CreateIndex
CREATE INDEX "AthleteProfile_tenant_id_idx" ON "AthleteProfile"("tenant_id");

-- CreateIndex
CREATE INDEX "AthleteProfile_user_id_idx" ON "AthleteProfile"("user_id");

-- CreateIndex
CREATE INDEX "AthleteProfile_district_idx" ON "AthleteProfile"("district");

-- CreateIndex
CREATE INDEX "AthleteProfile_province_idx" ON "AthleteProfile"("province");

-- CreateIndex
CREATE INDEX "TournamentBracket_tenant_id_tournament_id_status_idx" ON "TournamentBracket"("tenant_id", "tournament_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "TournamentBracket_tenant_id_tournament_id_stage_key" ON "TournamentBracket"("tenant_id", "tournament_id", "stage");

-- CreateIndex
CREATE INDEX "BracketMatch_tenant_id_bracket_id_status_idx" ON "BracketMatch"("tenant_id", "bracket_id", "status");

-- CreateIndex
CREATE INDEX "BracketMatch_tenant_id_fixture_id_idx" ON "BracketMatch"("tenant_id", "fixture_id");

-- CreateIndex
CREATE UNIQUE INDEX "BracketMatch_tenant_id_bracket_id_match_number_key" ON "BracketMatch"("tenant_id", "bracket_id", "match_number");

-- CreateIndex
CREATE INDEX "LiveMatchUpdate_tenant_id_fixture_id_created_at_idx" ON "LiveMatchUpdate"("tenant_id", "fixture_id", "created_at");

-- CreateIndex
CREATE INDEX "LiveMatchUpdate_tenant_id_fixture_id_update_time_idx" ON "LiveMatchUpdate"("tenant_id", "fixture_id", "update_time");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefreshToken" ADD CONSTRAINT "RefreshToken_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailVerificationToken" ADD CONSTRAINT "EmailVerificationToken_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailVerificationToken" ADD CONSTRAINT "EmailVerificationToken_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TenantFeatureConfig" ADD CONSTRAINT "TenantFeatureConfig_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TenantSubscription" ADD CONSTRAINT "TenantSubscription_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TenantSubscription" ADD CONSTRAINT "TenantSubscription_slip_file_asset_id_tenant_id_fkey" FOREIGN KEY ("slip_file_asset_id", "tenant_id") REFERENCES "FileAsset"("id", "tenant_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TenantSubscription" ADD CONSTRAINT "TenantSubscription_reviewed_by_user_id_fkey" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SuperAdminProfile" ADD CONSTRAINT "SuperAdminProfile_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SuperAdminProfile" ADD CONSTRAINT "SuperAdminProfile_avatar_file_asset_id_fkey" FOREIGN KEY ("avatar_file_asset_id") REFERENCES "FileAsset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FileAsset" ADD CONSTRAINT "FileAsset_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FileAsset" ADD CONSTRAINT "FileAsset_uploader_id_fkey" FOREIGN KEY ("uploader_id") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeacherProfile" ADD CONSTRAINT "TeacherProfile_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeacherProfile" ADD CONSTRAINT "TeacherProfile_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Package" ADD CONSTRAINT "Package_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Package" ADD CONSTRAINT "Package_teacher_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "TeacherProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PackageCourse" ADD CONSTRAINT "PackageCourse_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PackageCourse" ADD CONSTRAINT "PackageCourse_package_id_fkey" FOREIGN KEY ("package_id") REFERENCES "Package"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PackageCourse" ADD CONSTRAINT "PackageCourse_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PackageSubscription" ADD CONSTRAINT "PackageSubscription_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PackageSubscription" ADD CONSTRAINT "PackageSubscription_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "StudentProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PackageSubscription" ADD CONSTRAINT "PackageSubscription_package_id_fkey" FOREIGN KEY ("package_id") REFERENCES "Package"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PackageSubscription" ADD CONSTRAINT "PackageSubscription_submitted_by_user_id_fkey" FOREIGN KEY ("submitted_by_user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PackageSubscription" ADD CONSTRAINT "PackageSubscription_approved_by_user_id_fkey" FOREIGN KEY ("approved_by_user_id") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PackageSubscription" ADD CONSTRAINT "PackageSubscription_slip_file_asset_id_tenant_id_fkey" FOREIGN KEY ("slip_file_asset_id", "tenant_id") REFERENCES "FileAsset"("id", "tenant_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentTransaction" ADD CONSTRAINT "PaymentTransaction_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentTransaction" ADD CONSTRAINT "PaymentTransaction_package_subscription_id_fkey" FOREIGN KEY ("package_subscription_id") REFERENCES "PackageSubscription"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentTransaction" ADD CONSTRAINT "PaymentTransaction_tenant_subscription_id_fkey" FOREIGN KEY ("tenant_subscription_id") REFERENCES "TenantSubscription"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentTransaction" ADD CONSTRAINT "PaymentTransaction_sports_payment_id_fkey" FOREIGN KEY ("sports_payment_id") REFERENCES "SportsRegistrationPayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Course" ADD CONSTRAINT "Course_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Course" ADD CONSTRAINT "Course_teacher_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "TeacherProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourseModule" ADD CONSTRAINT "CourseModule_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourseModule" ADD CONSTRAINT "CourseModule_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "Course"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lesson" ADD CONSTRAINT "Lesson_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lesson" ADD CONSTRAINT "Lesson_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "Course"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lesson" ADD CONSTRAINT "Lesson_module_id_fkey" FOREIGN KEY ("module_id") REFERENCES "CourseModule"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lesson" ADD CONSTRAINT "Lesson_file_asset_id_tenant_id_fkey" FOREIGN KEY ("file_asset_id", "tenant_id") REFERENCES "FileAsset"("id", "tenant_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Enrollment" ADD CONSTRAINT "Enrollment_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Enrollment" ADD CONSTRAINT "Enrollment_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "Course"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Enrollment" ADD CONSTRAINT "Enrollment_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "StudentProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Enrollment" ADD CONSTRAINT "Enrollment_latest_package_subscription_id_fkey" FOREIGN KEY ("latest_package_subscription_id") REFERENCES "PackageSubscription"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentProfile" ADD CONSTRAINT "StudentProfile_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentProfile" ADD CONSTRAINT "StudentProfile_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentLessonCompletion" ADD CONSTRAINT "StudentLessonCompletion_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentLessonCompletion" ADD CONSTRAINT "StudentLessonCompletion_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "StudentProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentLessonCompletion" ADD CONSTRAINT "StudentLessonCompletion_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "Course"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentLessonCompletion" ADD CONSTRAINT "StudentLessonCompletion_lesson_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "Lesson"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ParentProfile" ADD CONSTRAINT "ParentProfile_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ParentProfile" ADD CONSTRAINT "ParentProfile_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ParentStudentLink" ADD CONSTRAINT "ParentStudentLink_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ParentStudentLink" ADD CONSTRAINT "ParentStudentLink_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "ParentProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ParentStudentLink" ADD CONSTRAINT "ParentStudentLink_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "StudentProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ParentStudentLink" ADD CONSTRAINT "ParentStudentLink_revoked_by_user_id_fkey" FOREIGN KEY ("revoked_by_user_id") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assignment" ADD CONSTRAINT "Assignment_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assignment" ADD CONSTRAINT "Assignment_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "Course"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assignment" ADD CONSTRAINT "Assignment_teacher_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "TeacherProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assignment" ADD CONSTRAINT "Assignment_attachment_file_asset_id_tenant_id_fkey" FOREIGN KEY ("attachment_file_asset_id", "tenant_id") REFERENCES "FileAsset"("id", "tenant_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssignmentSubmission" ADD CONSTRAINT "AssignmentSubmission_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssignmentSubmission" ADD CONSTRAINT "AssignmentSubmission_assignment_id_fkey" FOREIGN KEY ("assignment_id") REFERENCES "Assignment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssignmentSubmission" ADD CONSTRAINT "AssignmentSubmission_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "StudentProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssignmentSubmission" ADD CONSTRAINT "AssignmentSubmission_submission_file_asset_id_tenant_id_fkey" FOREIGN KEY ("submission_file_asset_id", "tenant_id") REFERENCES "FileAsset"("id", "tenant_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Quiz" ADD CONSTRAINT "Quiz_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Quiz" ADD CONSTRAINT "Quiz_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "Course"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Quiz" ADD CONSTRAINT "Quiz_teacher_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "TeacherProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuizQuestion" ADD CONSTRAINT "QuizQuestion_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuizQuestion" ADD CONSTRAINT "QuizQuestion_quiz_id_fkey" FOREIGN KEY ("quiz_id") REFERENCES "Quiz"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuizQuestionAnswer" ADD CONSTRAINT "QuizQuestionAnswer_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuizQuestionAnswer" ADD CONSTRAINT "QuizQuestionAnswer_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "QuizQuestion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuizAttempt" ADD CONSTRAINT "QuizAttempt_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuizAttempt" ADD CONSTRAINT "QuizAttempt_quiz_id_fkey" FOREIGN KEY ("quiz_id") REFERENCES "Quiz"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuizAttempt" ADD CONSTRAINT "QuizAttempt_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "StudentProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiveClassSession" ADD CONSTRAINT "LiveClassSession_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiveClassSession" ADD CONSTRAINT "LiveClassSession_teacher_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "TeacherProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiveClassSession" ADD CONSTRAINT "LiveClassSession_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "Course"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiveClassSession" ADD CONSTRAINT "LiveClassSession_package_id_fkey" FOREIGN KEY ("package_id") REFERENCES "Package"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiveClassAttendance" ADD CONSTRAINT "LiveClassAttendance_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiveClassAttendance" ADD CONSTRAINT "LiveClassAttendance_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "LiveClassSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiveClassAttendance" ADD CONSTRAINT "LiveClassAttendance_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "StudentProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LibraryResource" ADD CONSTRAINT "LibraryResource_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LibraryResource" ADD CONSTRAINT "LibraryResource_teacher_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "TeacherProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LibraryResource" ADD CONSTRAINT "LibraryResource_package_id_fkey" FOREIGN KEY ("package_id") REFERENCES "Package"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LibraryResource" ADD CONSTRAINT "LibraryResource_file_asset_id_tenant_id_fkey" FOREIGN KEY ("file_asset_id", "tenant_id") REFERENCES "FileAsset"("id", "tenant_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SavedLibraryResource" ADD CONSTRAINT "SavedLibraryResource_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SavedLibraryResource" ADD CONSTRAINT "SavedLibraryResource_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SavedLibraryResource" ADD CONSTRAINT "SavedLibraryResource_resource_id_fkey" FOREIGN KEY ("resource_id") REFERENCES "LibraryResource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Announcement" ADD CONSTRAINT "Announcement_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Announcement" ADD CONSTRAINT "Announcement_author_user_id_fkey" FOREIGN KEY ("author_user_id") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnnouncementRead" ADD CONSTRAINT "AnnouncementRead_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnnouncementRead" ADD CONSTRAINT "AnnouncementRead_announcement_id_fkey" FOREIGN KEY ("announcement_id") REFERENCES "Announcement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnnouncementRead" ADD CONSTRAINT "AnnouncementRead_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_sender_id_fkey" FOREIGN KEY ("sender_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_receiver_id_fkey" FOREIGN KEY ("receiver_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_recipient_id_fkey" FOREIGN KEY ("recipient_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationChannelConfig" ADD CONSTRAINT "NotificationChannelConfig_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationTemplate" ADD CONSTRAINT "NotificationTemplate_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationDispatch" ADD CONSTRAINT "NotificationDispatch_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationDispatch" ADD CONSTRAINT "NotificationDispatch_notification_id_fkey" FOREIGN KEY ("notification_id") REFERENCES "Notification"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationDeliveryAttempt" ADD CONSTRAINT "NotificationDeliveryAttempt_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationDeliveryAttempt" ADD CONSTRAINT "NotificationDeliveryAttempt_dispatch_id_fkey" FOREIGN KEY ("dispatch_id") REFERENCES "NotificationDispatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReferralSettings" ADD CONSTRAINT "ReferralSettings_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentReferral" ADD CONSTRAINT "StudentReferral_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentReferral" ADD CONSTRAINT "StudentReferral_referrer_student_id_fkey" FOREIGN KEY ("referrer_student_id") REFERENCES "StudentProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentReferral" ADD CONSTRAINT "StudentReferral_referred_student_id_fkey" FOREIGN KEY ("referred_student_id") REFERENCES "StudentProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReferralOffer" ADD CONSTRAINT "ReferralOffer_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReferralOfferAssignment" ADD CONSTRAINT "ReferralOfferAssignment_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReferralOfferAssignment" ADD CONSTRAINT "ReferralOfferAssignment_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "StudentProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReferralOfferAssignment" ADD CONSTRAINT "ReferralOfferAssignment_offer_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "ReferralOffer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SportsLocation" ADD CONSTRAINT "SportsLocation_parent_location_id_fkey" FOREIGN KEY ("parent_location_id") REFERENCES "SportsLocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SportsEvent" ADD CONSTRAINT "SportsEvent_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SportsEvent" ADD CONSTRAINT "SportsEvent_discipline_id_fkey" FOREIGN KEY ("discipline_id") REFERENCES "SportsDiscipline"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SportsDiscipline" ADD CONSTRAINT "SportsDiscipline_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SportsRegistration" ADD CONSTRAINT "SportsRegistration_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SportsRegistration" ADD CONSTRAINT "SportsRegistration_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "SportsEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SportsRegistration" ADD CONSTRAINT "SportsRegistration_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SportsTeam" ADD CONSTRAINT "SportsTeam_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SportsTeam" ADD CONSTRAINT "SportsTeam_coach_id_fkey" FOREIGN KEY ("coach_id") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SportsTournament" ADD CONSTRAINT "SportsTournament_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SportsFixture" ADD CONSTRAINT "SportsFixture_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SportsFixture" ADD CONSTRAINT "SportsFixture_tournament_id_fkey" FOREIGN KEY ("tournament_id") REFERENCES "SportsTournament"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SportsFixture" ADD CONSTRAINT "SportsFixture_home_team_id_fkey" FOREIGN KEY ("home_team_id") REFERENCES "SportsTeam"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SportsFixture" ADD CONSTRAINT "SportsFixture_away_team_id_fkey" FOREIGN KEY ("away_team_id") REFERENCES "SportsTeam"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SportsRegistrationPayment" ADD CONSTRAINT "SportsRegistrationPayment_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SportsRegistrationPayment" ADD CONSTRAINT "SportsRegistrationPayment_registration_id_fkey" FOREIGN KEY ("registration_id") REFERENCES "SportsRegistration"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SportsRegistrationPayment" ADD CONSTRAINT "SportsRegistrationPayment_slip_file_asset_id_tenant_id_fkey" FOREIGN KEY ("slip_file_asset_id", "tenant_id") REFERENCES "FileAsset"("id", "tenant_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SportsTeamMember" ADD CONSTRAINT "SportsTeamMember_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SportsTeamMember" ADD CONSTRAINT "SportsTeamMember_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "SportsTeam"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SportsTeamMember" ADD CONSTRAINT "SportsTeamMember_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SportsTeamInvitation" ADD CONSTRAINT "SportsTeamInvitation_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SportsTeamInvitation" ADD CONSTRAINT "SportsTeamInvitation_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "SportsTeam"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SportsTeamInvitation" ADD CONSTRAINT "SportsTeamInvitation_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AthleteProfile" ADD CONSTRAINT "AthleteProfile_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AthleteProfile" ADD CONSTRAINT "AthleteProfile_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TournamentBracket" ADD CONSTRAINT "TournamentBracket_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TournamentBracket" ADD CONSTRAINT "TournamentBracket_tournament_id_fkey" FOREIGN KEY ("tournament_id") REFERENCES "SportsTournament"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BracketMatch" ADD CONSTRAINT "BracketMatch_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BracketMatch" ADD CONSTRAINT "BracketMatch_bracket_id_fkey" FOREIGN KEY ("bracket_id") REFERENCES "TournamentBracket"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BracketMatch" ADD CONSTRAINT "BracketMatch_fixture_id_fkey" FOREIGN KEY ("fixture_id") REFERENCES "SportsFixture"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiveMatchUpdate" ADD CONSTRAINT "LiveMatchUpdate_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiveMatchUpdate" ADD CONSTRAINT "LiveMatchUpdate_fixture_id_fkey" FOREIGN KEY ("fixture_id") REFERENCES "SportsFixture"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
