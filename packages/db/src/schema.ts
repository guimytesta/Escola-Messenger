// Espelho tipado das tabelas para consultas (Drizzle). A fonte da verdade são as migrations SQL.
import {
  bigint, boolean, date, inet, integer, jsonb, pgTable, primaryKey, text, timestamp, uuid,
} from 'drizzle-orm/pg-core';

const ts = (name: string) => timestamp(name, { withTimezone: true });

export const schools = pgTable('schools', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  slug: text('slug').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const schoolSettings = pgTable('school_settings', {
  schoolId: uuid('school_id').primaryKey(),
  theme: jsonb('theme').notNull().default({}),
  institutional: jsonb('institutional').notNull().default({}),
  security: jsonb('security').notNull().default({ twoFactorRoles: [] }),
  attendance: jsonb('attendance').notNull().default({ notifyAbsence: true }),
  library: jsonb('library').notNull().default({ loanDays: 7, maxLoansPerStudent: 2 }),
  pwa: jsonb('pwa').notNull().default({}),
  domain: text('domain'),
  basePath: text('base_path').notNull().default('/'),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  schoolId: uuid('school_id').notNull(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull(),
  status: text('status', { enum: ['invited', 'active', 'suspended'] }).notNull().default('invited'),
  emailVerified: boolean('email_verified').notNull().default(false),
  twoFactorEnabled: boolean('two_factor_enabled').notNull().default(false),
  image: text('image'),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const roles = pgTable('roles', {
  id: uuid('id').primaryKey().defaultRandom(),
  schoolId: uuid('school_id').notNull(),
  key: text('key').notNull(),
  name: text('name').notNull(),
  isSystem: boolean('is_system').notNull().default(false),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const rolePermissions = pgTable('role_permissions', {
  roleId: uuid('role_id').notNull(),
  resource: text('resource').notNull(),
  level: text('level', { enum: ['none', 'read', 'write', 'admin'] }).notNull(),
  scope: text('scope', { enum: ['all', 'linked'] }).notNull(),
}, (t) => [primaryKey({ columns: [t.roleId, t.resource] })]);

export const userRoles = pgTable('user_roles', {
  userId: uuid('user_id').notNull(),
  roleId: uuid('role_id').notNull(),
}, (t) => [primaryKey({ columns: [t.userId, t.roleId] })]);

export const permissionGrants = pgTable('permission_grants', {
  id: uuid('id').primaryKey().defaultRandom(),
  schoolId: uuid('school_id').notNull(),
  userId: uuid('user_id').notNull(),
  resource: text('resource').notNull(),
  level: text('level', { enum: ['read', 'write', 'admin'] }).notNull(),
  classId: uuid('class_id'),
  studentId: uuid('student_id'),
  expiresAt: ts('expires_at'),
  grantedBy: uuid('granted_by'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const auditLog = pgTable('audit_log', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  schoolId: uuid('school_id').notNull(),
  actorUserId: uuid('actor_user_id'),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: uuid('entity_id'),
  studentId: uuid('student_id'),
  before: jsonb('before'),
  after: jsonb('after'),
  ip: inet('ip'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const educationLevels = pgTable('education_levels', {
  id: uuid('id').primaryKey().defaultRandom(),
  schoolId: uuid('school_id').notNull(),
  name: text('name').notNull(),
  position: integer('position').notNull().default(0),
});

export const shifts = pgTable('shifts', {
  id: uuid('id').primaryKey().defaultRandom(),
  schoolId: uuid('school_id').notNull(),
  name: text('name').notNull(),
});

export const classes = pgTable('classes', {
  id: uuid('id').primaryKey().defaultRandom(),
  schoolId: uuid('school_id').notNull(),
  name: text('name').notNull(),
  schoolYear: integer('school_year').notNull(),
  educationLevelId: uuid('education_level_id'),
  shiftId: uuid('shift_id'),
  active: boolean('active').notNull().default(true),
});

export const students = pgTable('students', {
  id: uuid('id').primaryKey().defaultRandom(),
  schoolId: uuid('school_id').notNull(),
  fullName: text('full_name').notNull(),
  birthDate: date('birth_date').notNull(),
  registration: text('registration'),
  status: text('status', { enum: ['active', 'inactive'] }).notNull().default('active'),
});

export const guardians = pgTable('guardians', {
  id: uuid('id').primaryKey().defaultRandom(),
  schoolId: uuid('school_id').notNull(),
  userId: uuid('user_id'),
  fullName: text('full_name').notNull(),
  email: text('email'),
  phone: text('phone'),
});

export const studentGuardians = pgTable('student_guardians', {
  schoolId: uuid('school_id').notNull(),
  studentId: uuid('student_id').notNull(),
  guardianId: uuid('guardian_id').notNull(),
  relationship: text('relationship').notNull(),
  permissions: text('permissions').array().notNull().default([]),
  emergencyContact: boolean('emergency_contact').notNull().default(false),
}, (t) => [primaryKey({ columns: [t.studentId, t.guardianId] })]);

export const staff = pgTable('staff', {
  userId: uuid('user_id').primaryKey(),
  schoolId: uuid('school_id').notNull(),
  jobTitle: text('job_title'),
  phone: text('phone'),
});

export const classStaff = pgTable('class_staff', {
  schoolId: uuid('school_id').notNull(),
  classId: uuid('class_id').notNull(),
  userId: uuid('user_id').notNull(),
}, (t) => [primaryKey({ columns: [t.classId, t.userId] })]);

export const classStudents = pgTable('class_students', {
  schoolId: uuid('school_id').notNull(),
  classId: uuid('class_id').notNull(),
  studentId: uuid('student_id').notNull(),
  schoolYear: integer('school_year').notNull(),
}, (t) => [primaryKey({ columns: [t.classId, t.studentId] })]);

export const environments = pgTable('environments', {
  id: uuid('id').primaryKey().defaultRandom(),
  schoolId: uuid('school_id').notNull(),
  key: text('key').notNull(),
  displayName: text('display_name').notNull(),
  enabled: boolean('enabled').notNull().default(true),
});

export const authSessions = pgTable('auth_sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  schoolId: uuid('school_id').notNull(),
  userId: uuid('user_id').notNull(),
  token: text('token').notNull(),
  expiresAt: ts('expires_at').notNull(),
});

export const authVerifications = pgTable('auth_verifications', {
  id: uuid('id').primaryKey().defaultRandom(),
  schoolId: uuid('school_id').notNull(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: ts('expires_at').notNull(),
});

export const authTwoFactor = pgTable('auth_two_factor', {
  id: uuid('id').primaryKey().defaultRandom(),
  schoolId: uuid('school_id').notNull(),
  userId: uuid('user_id').notNull(),
});

export const posts = pgTable('posts', {
  id: uuid('id').primaryKey().defaultRandom(),
  schoolId: uuid('school_id').notNull(),
  authorId: uuid('author_id').notNull(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  pinned: boolean('pinned').notNull().default(false),
  status: text('status', { enum: ['published', 'archived'] }).notNull().default('published'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const calendarEvents = pgTable('calendar_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  schoolId: uuid('school_id').notNull(),
  authorId: uuid('author_id').notNull(),
  postId: uuid('post_id'),
  title: text('title').notNull(),
  description: text('description'),
  location: text('location'),
  startsAt: ts('starts_at').notNull(),
  endsAt: ts('ends_at'),
  allDay: boolean('all_day').notNull().default(false),
});

const audienceKind = text('kind', { enum: ['school', 'level', 'shift', 'class', 'student'] }).notNull();

export const postAudiences = pgTable('post_audiences', {
  schoolId: uuid('school_id').notNull(),
  postId: uuid('post_id').notNull(),
  kind: audienceKind,
  refId: uuid('ref_id'),
});

export const eventAudiences = pgTable('event_audiences', {
  schoolId: uuid('school_id').notNull(),
  eventId: uuid('event_id').notNull(),
  kind: audienceKind,
  refId: uuid('ref_id'),
});

export const notifications = pgTable('notifications', {
  id: uuid('id').primaryKey().defaultRandom(),
  schoolId: uuid('school_id').notNull(),
  userId: uuid('user_id').notNull(),
  kind: text('kind', { enum: ['post', 'event', 'message', 'attendance', 'health', 'consent', 'incident'] }).notNull(),
  entityId: uuid('entity_id'),
  createdAt: ts('created_at').notNull().defaultNow(),
  readAt: ts('read_at'),
});

export const conversations = pgTable('conversations', {
  id: uuid('id').primaryKey().defaultRandom(),
  schoolId: uuid('school_id').notNull(),
  kind: text('kind', { enum: ['classroom', 'coordination'] }).notNull(),
  studentId: uuid('student_id').notNull(),
  subject: text('subject'),
  status: text('status', { enum: ['open', 'in_progress', 'waiting', 'done'] }).notNull().default('open'),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  lastMessageAt: ts('last_message_at').notNull().defaultNow(),
});

export const messages = pgTable('messages', {
  id: uuid('id').primaryKey().defaultRandom(),
  seq: bigint('seq', { mode: 'number' }).notNull().generatedAlwaysAsIdentity(),
  schoolId: uuid('school_id').notNull(),
  conversationId: uuid('conversation_id').notNull(),
  senderId: uuid('sender_id').notNull(),
  body: text('body').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const conversationReads = pgTable('conversation_reads', {
  schoolId: uuid('school_id').notNull(),
  conversationId: uuid('conversation_id').notNull(),
  userId: uuid('user_id').notNull(),
  lastReadSeq: bigint('last_read_seq', { mode: 'number' }).notNull().default(0),
}, (t) => [primaryKey({ columns: [t.conversationId, t.userId] })]);

export const attachments = pgTable('attachments', {
  id: uuid('id').primaryKey().defaultRandom(),
  schoolId: uuid('school_id').notNull(),
  uploaderId: uuid('uploader_id').notNull(),
  messageId: uuid('message_id'),
  postId: uuid('post_id'),
  medicationId: uuid('medication_id'),
  mime: text('mime', { enum: ['image/jpeg', 'image/png', 'image/webp'] }).notNull(),
  size: integer('size').notNull(),
  storageKey: text('storage_key').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const pushSubscriptions = pgTable('push_subscriptions', {
  id: uuid('id').primaryKey().defaultRandom(),
  schoolId: uuid('school_id').notNull(),
  userId: uuid('user_id').notNull(),
  endpoint: text('endpoint').notNull(),
  p256dh: text('p256dh').notNull(),
  auth: text('auth').notNull(),
  userAgent: text('user_agent'),
  failureCount: integer('failure_count').notNull().default(0),
  createdAt: ts('created_at').notNull().defaultNow(),
  lastSuccessAt: ts('last_success_at'),
});

export const notificationPreferences = pgTable('notification_preferences', {
  schoolId: uuid('school_id').notNull(),
  userId: uuid('user_id').notNull(),
  kind: text('kind', { enum: ['post', 'event', 'message', 'attendance', 'health', 'consent', 'incident'] }).notNull(),
  push: boolean('push').notNull().default(true),
}, (t) => [primaryKey({ columns: [t.userId, t.kind] })]);

export const domainEvents = pgTable('domain_events', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  schoolId: uuid('school_id').notNull(),
  type: text('type', { enum: ['post.published', 'event.created', 'message.sent', 'attendance.absent', 'health.notice', 'consent.created', 'incident.released'] }).notNull(),
  payload: jsonb('payload').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  processedAt: ts('processed_at'),
  attempts: integer('attempts').notNull().default(0),
  nextAttemptAt: ts('next_attempt_at').notNull().defaultNow(),
  lastError: text('last_error'),
});

export const attendanceRecords = pgTable('attendance_records', {
  id: uuid('id').primaryKey().defaultRandom(),
  schoolId: uuid('school_id').notNull(),
  studentId: uuid('student_id').notNull(),
  recordDate: date('record_date').notNull(),
  status: text('status', { enum: ['present', 'absent'] }).notNull(),
  justification: text('justification'),
  changedBy: uuid('changed_by').notNull(),
  changedAt: ts('changed_at').notNull().defaultNow(),
});

export const routineEntries = pgTable('routine_entries', {
  id: uuid('id').primaryKey().defaultRandom(),
  schoolId: uuid('school_id').notNull(),
  studentId: uuid('student_id').notNull(),
  recordDate: date('record_date').notNull(),
  category: text('category', { enum: ['meal', 'sleep', 'hygiene', 'activity', 'behavior', 'note'] }).notNull(),
  data: jsonb('data').notNull(),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const books = pgTable('books', {
  id: uuid('id').primaryKey().defaultRandom(),
  schoolId: uuid('school_id').notNull(),
  title: text('title').notNull(),
  author: text('author').notNull().default(''),
  code: text('code').notNull().default(''),
  copies: integer('copies').notNull().default(1),
  active: boolean('active').notNull().default(true),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const bookLoans = pgTable('book_loans', {
  id: uuid('id').primaryKey().defaultRandom(),
  schoolId: uuid('school_id').notNull(),
  bookId: uuid('book_id').notNull(),
  studentId: uuid('student_id').notNull(),
  loanedOn: date('loaned_on').notNull(),
  dueOn: date('due_on').notNull(),
  returnedAt: ts('returned_at'),
  loanedBy: uuid('loaned_by').notNull(),
  returnedBy: uuid('returned_by'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const healthAlerts = pgTable('health_alerts', {
  id: uuid('id').primaryKey().defaultRandom(),
  schoolId: uuid('school_id').notNull(),
  studentId: uuid('student_id').notNull(),
  kind: text('kind', { enum: ['allergy', 'food_restriction', 'condition'] }).notNull(),
  severity: text('severity', { enum: ['attention', 'severe'] }).notNull().default('attention'),
  description: text('description').notNull(),
  active: boolean('active').notNull().default(true),
  createdBy: uuid('created_by').notNull(),
  validatedBy: uuid('validated_by'),
  validatedAt: ts('validated_at'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const medications = pgTable('medications', {
  id: uuid('id').primaryKey().defaultRandom(),
  schoolId: uuid('school_id').notNull(),
  studentId: uuid('student_id').notNull(),
  name: text('name').notNull(),
  dose: text('dose').notNull(),
  schedule: text('schedule').notNull(),
  startDate: date('start_date').notNull(),
  endDate: date('end_date').notNull(),
  status: text('status', { enum: ['pending', 'validated', 'rejected', 'cancelled'] }).notNull().default('pending'),
  rejectReason: text('reject_reason'),
  submittedBy: uuid('submitted_by').notNull(),
  decidedBy: uuid('decided_by'),
  decidedAt: ts('decided_at'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const medicationAdministrations = pgTable('medication_administrations', {
  id: uuid('id').primaryKey().defaultRandom(),
  schoolId: uuid('school_id').notNull(),
  medicationId: uuid('medication_id').notNull(),
  studentId: uuid('student_id').notNull(),
  administeredOn: date('administered_on').notNull(),
  administeredAt: ts('administered_at').notNull().defaultNow(),
  doseGiven: text('dose_given').notNull(),
  note: text('note').notNull().default(''),
  administeredBy: uuid('administered_by').notNull(),
});

export const consentRequests = pgTable('consent_requests', {
  id: uuid('id').primaryKey().defaultRandom(),
  schoolId: uuid('school_id').notNull(),
  kind: text('kind', { enum: ['outing', 'image', 'general', 'poll'] }).notNull(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  eventDate: date('event_date'),
  deadline: date('deadline'),
  classId: uuid('class_id'),
  closed: boolean('closed').notNull().default(false),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const consentResponses = pgTable('consent_responses', {
  id: uuid('id').primaryKey().defaultRandom(),
  schoolId: uuid('school_id').notNull(),
  requestId: uuid('request_id').notNull(),
  studentId: uuid('student_id').notNull(),
  answer: text('answer', { enum: ['yes', 'no'] }),
  optionId: uuid('option_id'),
  answeredBy: uuid('answered_by').notNull(),
  answeredAt: ts('answered_at').notNull().defaultNow(),
});

export const consentOptions = pgTable('consent_options', {
  id: uuid('id').primaryKey().defaultRandom(),
  schoolId: uuid('school_id').notNull(),
  requestId: uuid('request_id').notNull(),
  position: integer('position').notNull(),
  label: text('label').notNull(),
});

export const incidents = pgTable('incidents', {
  id: uuid('id').primaryKey().defaultRandom(),
  schoolId: uuid('school_id').notNull(),
  studentId: uuid('student_id').notNull(),
  occurredOn: date('occurred_on').notNull(),
  kind: text('kind', { enum: ['behavior', 'conflict', 'accident', 'health', 'other'] }).notNull(),
  severity: text('severity', { enum: ['low', 'medium', 'high'] }).notNull(),
  description: text('description').notNull(),
  actionsTaken: text('actions_taken').notNull().default(''),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  releasedBy: uuid('released_by'),
  releasedAt: ts('released_at'),
});

export const routineClassNotes = pgTable('routine_class_notes', {
  id: uuid('id').primaryKey().defaultRandom(),
  schoolId: uuid('school_id').notNull(),
  classId: uuid('class_id').notNull(),
  noteDate: date('note_date').notNull(),
  body: text('body').notNull(),
  updatedBy: uuid('updated_by').notNull(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const importRuns = pgTable('import_runs', {
  id: uuid('id').primaryKey().defaultRandom(),
  schoolId: uuid('school_id').notNull(),
  area: text('area').notNull(),
  fileName: text('file_name').notNull(),
  userId: uuid('user_id'),
  rowsRead: integer('rows_read').notNull(),
  created: integer('created').notNull(),
  skipped: integer('skipped').notNull(),
  failed: integer('failed').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const consentResponseChanges = pgTable('consent_response_changes', {
  id: uuid('id').primaryKey().defaultRandom(),
  schoolId: uuid('school_id').notNull(),
  requestId: uuid('request_id').notNull(),
  studentId: uuid('student_id').notNull(),
  previousAnswer: text('previous_answer', { enum: ['yes', 'no'] }),
  proposedAnswer: text('proposed_answer', { enum: ['yes', 'no'] }).notNull(),
  reason: text('reason').notNull(),
  requestedBy: uuid('requested_by').notNull(),
  requestedAt: ts('requested_at').notNull().defaultNow(),
  status: text('status', { enum: ['pending', 'confirmed', 'declined'] }).notNull().default('pending'),
  decidedBy: uuid('decided_by'),
  decidedAt: ts('decided_at'),
});

export const nativePushTokens = pgTable('native_push_tokens', {
  id: uuid('id').primaryKey().defaultRandom(),
  schoolId: uuid('school_id').notNull(),
  userId: uuid('user_id').notNull(),
  platform: text('platform', { enum: ['ios', 'android'] }).notNull(),
  token: text('token').notNull(),
  appId: text('app_id').notNull(),
  failureCount: integer('failure_count').notNull().default(0),
  createdAt: ts('created_at').notNull().defaultNow(),
  lastSuccessAt: ts('last_success_at'),
});
