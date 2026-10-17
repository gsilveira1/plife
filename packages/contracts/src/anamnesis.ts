import { z } from 'zod';
import { CursorQuery, isoDateTime, page, uuid } from './common.js';
import { AnamnesisStatus, ClientModality } from './enums.js';

/** Question types of an anamnesis template (section 8.4). */
export const QuestionType = z.enum([
  'BOOLEAN',
  'TEXT',
  'LONG_TEXT',
  'NUMBER',
  'DATE',
  'CHOICE',
  'MULTI_CHOICE',
]);
export type QuestionType = z.infer<typeof QuestionType>;

export const QuestionId = z.string().regex(/^[a-z0-9_.-]{1,64}$/);

/** Condition that shows a section or a question. All listed conditions must be true. */
export const ShowIf = z.object({
  /** Show only for these modalities (uses the modality recorded on the request). */
  modality: z.array(ClientModality).min(1).optional(),
  /** Show only when the answer of another question equals one of these values. */
  answer: z
    .object({
      questionId: QuestionId,
      equals: z.array(z.union([z.string(), z.boolean(), z.number()])),
    })
    .optional(),
});
export type ShowIf = z.infer<typeof ShowIf>;

export const Question = z.object({
  id: QuestionId,
  label: z.string().min(1).max(500),
  help: z.string().max(1000).optional(),
  type: QuestionType,
  required: z.boolean().default(false),
  options: z
    .array(z.object({ value: z.string().min(1).max(100), label: z.string().min(1).max(200) }))
    .optional(),
  showIf: ShowIf.optional(),
  /** RN38: a `true` answer raises the medical clearance alert. */
  medicalFlag: z.boolean().default(false),
});
export type Question = z.infer<typeof Question>;

export const Section = z.object({
  id: QuestionId,
  title: z.string().min(1).max(200),
  description: z.string().max(1000).optional(),
  showIf: ShowIf.optional(),
  questions: z.array(Question).min(1),
});
export type Section = z.infer<typeof Section>;

export const TemplateSchema = z.object({
  sections: z.array(Section).min(1),
});
export type TemplateSchema = z.infer<typeof TemplateSchema>;

export const AnamnesisTemplate = z.object({
  id: uuid,
  tenantId: uuid.nullable(),
  name: z.string(),
  version: z.number().int(),
  schema: TemplateSchema,
  createdAt: isoDateTime,
});
export type AnamnesisTemplate = z.infer<typeof AnamnesisTemplate>;

/** Additive (wave 2, anamnesis): response of `GET /anamnesis-templates`, the latest version of each name. */
export const AnamnesisTemplateList = z.object({ items: z.array(AnamnesisTemplate) });
export type AnamnesisTemplateList = z.infer<typeof AnamnesisTemplateList>;

/** A tenant copies the platform template, or saves a new version of its own template. */
export const SaveTemplateRequest = z.object({
  name: z.string().trim().min(2).max(120),
  schema: TemplateSchema,
  /** When set, the API creates `version + 1` of this template. */
  previousTemplateId: uuid.optional(),
});
export type SaveTemplateRequest = z.infer<typeof SaveTemplateRequest>;

export const RequestAnamnesisRequest = z.object({
  /** Default: the latest template of the tenant, or the platform template. */
  templateId: uuid.optional(),
});
export type RequestAnamnesisRequest = z.infer<typeof RequestAnamnesisRequest>;

export const AnswerValue = z.union([
  z.string().max(4000),
  z.boolean(),
  z.number(),
  z.array(z.string().max(100)).max(50),
]);
export type AnswerValue = z.infer<typeof AnswerValue>;

export const AnamnesisAnswers = z.record(QuestionId, AnswerValue);
export type AnamnesisAnswers = z.infer<typeof AnamnesisAnswers>;

export const Anamnesis = z.object({
  id: uuid,
  clientId: uuid,
  templateId: uuid,
  templateVersion: z.number().int(),
  status: AnamnesisStatus,
  modalityAtRequest: ClientModality,
  requestedAt: isoDateTime,
  expiresAt: isoDateTime,
  submittedAt: isoDateTime.nullable(),
  medicalClearanceAlert: z.boolean(),
  linkId: uuid.nullable(),
});
export type Anamnesis = z.infer<typeof Anamnesis>;

/** Trainer view: the request plus the decrypted answers. Reading the answers writes an audit row. */
export const AnamnesisDetail = Anamnesis.extend({
  schema: TemplateSchema,
  answers: AnamnesisAnswers.nullable(),
});
export type AnamnesisDetail = z.infer<typeof AnamnesisDetail>;

/** Response of `POST /clients/:id/anamneses`: the request and the link, with the plain token shown once. */
export const AnamnesisRequestCreated = z.object({
  anamnesis: Anamnesis,
  link: z.object({ id: uuid, url: z.string(), expiresAt: isoDateTime }),
});
export type AnamnesisRequestCreated = z.infer<typeof AnamnesisRequestCreated>;

export const ListAnamnesesQuery = CursorQuery.extend({ status: AnamnesisStatus.optional() });
export type ListAnamnesesQuery = z.infer<typeof ListAnamnesesQuery>;
export const AnamnesisPage = page(Anamnesis);
export type AnamnesisPage = z.infer<typeof AnamnesisPage>;

/** Client view through the link (RN19). */
export const LinkAnamnesisView = z.object({
  id: uuid,
  status: AnamnesisStatus,
  /** Additive (wave 2, anamnesis): the client keys its local draft by link and template version. */
  templateVersion: z.number().int(),
  modality: ClientModality,
  expiresAt: isoDateTime,
  submittedAt: isoDateTime.nullable(),
  schema: TemplateSchema,
  answers: AnamnesisAnswers.nullable(),
});
export type LinkAnamnesisView = z.infer<typeof LinkAnamnesisView>;

export const SubmitAnamnesisRequest = z.object({ answers: AnamnesisAnswers });
export type SubmitAnamnesisRequest = z.infer<typeof SubmitAnamnesisRequest>;
