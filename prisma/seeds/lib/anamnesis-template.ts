import { TemplateSchema } from '@personallife/contracts';
import type { Question, TemplateSchema as TemplateSchemaType } from '@personallife/contracts';

export const PLATFORM_TEMPLATE_NAME = 'Anamnese padrão PersonalLife';
export const PLATFORM_TEMPLATE_VERSION = 1;

/** PAR-Q+ general questions (pt-BR). A "sim" raises the medical clearance alert (RN38). */
const PARQ_QUESTIONS: { id: string; label: string }[] = [
  {
    id: 'parq.heart',
    label: 'Seu médico já disse que você tem um problema cardíaco OU pressão alta?',
  },
  {
    id: 'parq.chest_pain',
    label:
      'Você sente dor no peito em repouso, durante as atividades diárias OU quando faz atividade física?',
  },
  {
    id: 'parq.balance',
    label: 'Você perde o equilíbrio por tontura OU perdeu a consciência nos últimos 12 meses?',
  },
  {
    id: 'parq.chronic',
    label:
      'Você já foi diagnosticado com outra condição crônica (além de doença cardíaca ou pressão alta)?',
  },
  {
    id: 'parq.medication',
    label: 'Você toma atualmente medicamentos prescritos para uma condição crônica?',
  },
  {
    id: 'parq.joint',
    label:
      'Você tem atualmente (ou teve nos últimos 12 meses) um problema ósseo, articular ou de tecidos moles que pode piorar com a atividade física?',
  },
  {
    id: 'parq.supervision',
    label: 'Seu médico já disse que você só deve fazer atividade física sob supervisão médica?',
  },
];

function parqWithFollowUp(): Question[] {
  const questions: Question[] = [];
  for (const q of PARQ_QUESTIONS) {
    questions.push({
      id: q.id,
      label: q.label,
      type: 'BOOLEAN',
      required: true,
      medicalFlag: true,
    });
    questions.push({
      id: `${q.id}.details`,
      label: 'Se sim, descreva:',
      type: 'LONG_TEXT',
      required: false,
      medicalFlag: false,
      showIf: { answer: { questionId: q.id, equals: [true] } },
    });
  }
  return questions;
}

const q = (
  question: Omit<Question, 'required' | 'medicalFlag'> &
    Partial<Pick<Question, 'required' | 'medicalFlag'>>,
): Question => ({
  required: false,
  medicalFlag: false,
  ...question,
});

/** The platform template of section 8.4, validated against the contract. */
export const PLATFORM_TEMPLATE: TemplateSchemaType = TemplateSchema.parse({
  sections: [
    {
      id: 'parq',
      title: 'PAR-Q+ (prontidão para atividade física)',
      description: 'Responda sim ou não com sinceridade. Fonte: PAR-Q+ Collaboration.',
      questions: parqWithFollowUp(),
    },
    {
      id: 'health',
      title: 'Histórico de saúde',
      questions: [
        q({
          id: 'health.conditions',
          label: 'Doenças diagnosticadas (diabetes, hipertensão, asma, outras)',
          type: 'LONG_TEXT',
        }),
        q({ id: 'health.medications', label: 'Medicamentos em uso', type: 'LONG_TEXT' }),
        q({ id: 'health.surgeries', label: 'Cirurgias (quais e quando)', type: 'LONG_TEXT' }),
        q({ id: 'health.injuries', label: 'Lesões anteriores', type: 'LONG_TEXT' }),
        q({
          id: 'health.pain',
          label: 'Sente alguma dor atualmente?',
          type: 'BOOLEAN',
          required: true,
        }),
        q({
          id: 'health.pain.details',
          label: 'Onde e com que intensidade?',
          type: 'LONG_TEXT',
          showIf: { answer: { questionId: 'health.pain', equals: [true] } },
        }),
        q({
          id: 'health.pregnancy',
          label: 'Está gestante ou no pós-parto (até 6 meses)?',
          type: 'BOOLEAN',
        }),
        q({
          id: 'health.clearance',
          label: 'Tem liberação médica para atividade física?',
          type: 'CHOICE',
          options: [
            { value: 'yes', label: 'Sim' },
            { value: 'no', label: 'Não' },
            { value: 'unknown', label: 'Não sei' },
          ],
        }),
      ],
    },
    {
      id: 'goals',
      title: 'Objetivos',
      questions: [
        q({
          id: 'goals.primary',
          label: 'Objetivo principal',
          type: 'CHOICE',
          required: true,
          options: [
            { value: 'hypertrophy', label: 'Hipertrofia' },
            { value: 'fat_loss', label: 'Emagrecimento' },
            { value: 'conditioning', label: 'Condicionamento' },
            { value: 'health', label: 'Saúde e qualidade de vida' },
            { value: 'performance', label: 'Desempenho esportivo' },
            { value: 'other', label: 'Outro' },
          ],
        }),
        q({ id: 'goals.secondary', label: 'Objetivos secundários', type: 'TEXT' }),
        q({ id: 'goals.deadline', label: 'Prazo desejado', type: 'TEXT' }),
        q({
          id: 'goals.experience',
          label: 'Experiência com treino',
          type: 'CHOICE',
          required: true,
          options: [
            { value: 'none', label: 'Nunca treinei' },
            { value: 'beginner', label: 'Menos de 1 ano' },
            { value: 'intermediate', label: 'De 1 a 3 anos' },
            { value: 'advanced', label: 'Mais de 3 anos' },
          ],
        }),
      ],
    },
    {
      id: 'routine',
      title: 'Rotina',
      questions: [
        q({
          id: 'routine.sleep_hours',
          label: 'Horas de sono por noite',
          type: 'NUMBER',
          required: true,
        }),
        q({ id: 'routine.work', label: 'Trabalho (tipo e horários)', type: 'TEXT' }),
        q({
          id: 'routine.activity',
          label: 'Nível de atividade atual',
          type: 'CHOICE',
          required: true,
          options: [
            { value: 'sedentary', label: 'Sedentário' },
            { value: 'light', label: 'Leve' },
            { value: 'moderate', label: 'Moderado' },
            { value: 'intense', label: 'Intenso' },
          ],
        }),
        q({
          id: 'routine.days_per_week',
          label: 'Dias disponíveis por semana',
          type: 'NUMBER',
          required: true,
        }),
        q({ id: 'routine.smoking', label: 'Fuma?', type: 'BOOLEAN' }),
        q({
          id: 'routine.alcohol',
          label: 'Consome bebida alcoólica?',
          type: 'CHOICE',
          options: [
            { value: 'never', label: 'Nunca' },
            { value: 'sometimes', label: 'Às vezes' },
            { value: 'weekly', label: 'Toda semana' },
          ],
        }),
      ],
    },
    {
      id: 'remote',
      title: 'Treino a distância',
      description: 'Para quem treina sozinho seguindo a ficha.',
      showIf: { modality: ['CONSULTORIA', 'HIBRIDO'] },
      questions: [
        q({
          id: 'remote.place',
          label: 'Onde vai treinar?',
          type: 'MULTI_CHOICE',
          required: true,
          options: [
            { value: 'gym', label: 'Academia' },
            { value: 'home', label: 'Casa' },
            { value: 'outdoor', label: 'Ar livre' },
          ],
        }),
        q({ id: 'remote.equipment', label: 'Equipamentos disponíveis', type: 'LONG_TEXT' }),
        q({ id: 'remote.schedule', label: 'Dias e horários de treino', type: 'TEXT' }),
        q({ id: 'remote.solo_experience', label: 'Já treinou sozinho antes?', type: 'BOOLEAN' }),
        q({
          id: 'remote.guidance',
          label: 'Como prefere receber as orientações?',
          type: 'CHOICE',
          options: [
            { value: 'text', label: 'Texto' },
            { value: 'video', label: 'Vídeo' },
            { value: 'call', label: 'Chamada' },
          ],
        }),
      ],
    },
  ],
});
