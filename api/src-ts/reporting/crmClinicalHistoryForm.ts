/**
 * Historia clínica - formato DO-CA-012-RE03 (Anexo 3, rev. 18). The single source of the questions:
 * the web app (asesor and the client's link) renders whatever this returns, and answers are stored
 * by question id together with FORM_VERSION, so a future revision can change questions without
 * breaking histories already answered.
 *
 * Sections marked `soloMadre` only apply to titular 1 (the pregnant mother): pregnancy infections
 * and COVID-19 during the pregnancy.
 */

export const FORM_VERSION = 'DO-CA-012-RE03 rev18';

export interface HcQuestion {
  id: string;
  texto: string;
}

export interface HcSection {
  id: string;
  titulo: string;
  intro?: string;
  /** Placeholder for the explanation of a "Sí" (defaults to the generic one). */
  detalle?: string;
  soloMadre?: boolean;
  preguntas: HcQuestion[];
}

export const DEFAULT_DETALLE = 'Fecha de padecimiento, tratamiento o medicamento y estado de salud actual';

export const NOTAS_FORMATO = [
  'Las preguntas no son desarrolladas por Cryo-Cell de México S.A. de C.V.; las regulaciones nacionales (NOM-253-SSA1-2012) e internacionales (NetCord-FACT) exigen formularlas para determinar si los donantes reúnen las condiciones de seguridad necesarias. El cuestionario se maneja con carácter confidencial.',
  'A) En respuestas afirmativas explique: fecha de padecimiento, tipo de tratamiento o medicamento y estado de salud actual.',
  'B) Los datos deben ser de los padres BIOLÓGICOS. En adopción se solicita carta de adopción y la historia se aplica a la mamá gestante. En donación de óvulos o espermas se aplica al donante, así como a los papás gestantes.',
  'C) Es la primera fase del proceso de donación; la siguiente queda a espera de las pruebas serológicas y de infecciones bacterianas que por norma se realizan a una muestra sanguínea de la madre biológica y a las células del cordón.',
  'D) El objetivo primordial es almacenar CÉLULAS SEGURAS.',
];

const section = (n: number, titulo: string, preguntas: string[], extra: Partial<HcSection> = {}): HcSection => ({
  id: `s${n}`,
  titulo,
  ...extra,
  preguntas: preguntas.map((texto, i) => ({ id: `s${n}q${String(i + 1).padStart(2, '0')}`, texto })),
});

export const HC_SECTIONS: HcSection[] = [
  section(
    1,
    '1. Enfermedades',
    [
      'a. Cáncer',
      'b. Diabetes Mellitus tipo 1 y 2',
      'c. Leucemia',
      'd. Linfoma',
      'e. Enfermedades de la coagulación',
      'f. Enfermedades de las plaquetas',
      'g. Anemia',
      'h. Chagas o haber visto en su casa o sido picado por la chinche besucona',
      'i. Paludismo',
      'j. Babesiosis',
      'k. Leishmaniasis',
      'l. Fiebre Q crónica',
      'm. Brucelosis',
      'n. Toxoplasmosis',
      'o. Meningitis y/o encefalitis crónicas',
      'p. Hepatitis A, B o C',
      'q. Tuberculosis',
      'r. VIH/SIDA o prueba serológica positiva a VIH',
      's. Sífilis',
      't. Tripanosomiasis africana',
      'u. Fiebre del virus del Nilo Occidental',
      'v. Infección por virus HTLV I y II',
      'w. Sarcoma de Kaposi',
      'x. Enfermedades congénitas o hereditarias',
      'y. Diabetes insípida',
      'z. Enfermedades renales crónicas',
      'aa. Enfermedades hepáticas activas o crónicas',
      'bb. Enfermedades cardiovasculares',
      'cc. Enfermedades degenerativas del sistema nervioso central',
      'dd. Enfermedades autoinmunes que afecten a más de un órgano',
      'ee. Apoplejía',
      'ff. Epilepsia',
      'gg. En su familia existen antecedentes de enfermedades hereditarias, de los cromosomas o congénitas',
      'hh. Enfermedad de Addison',
      'ii. Endocarditis',
      'jj. Enfermedad intestinal inflamatoria (Crohn y colon ulceroso)',
      'kk. Fiebre Q aguda',
      'll. Lepra',
      'mm. Miastenia gravis',
      'nn. Enfermedad de Wilson',
    ],
    { intro: '¿Ha padecido usted alguna de las siguientes enfermedades? En caso afirmativo agregar fecha y tratamiento recibido.' },
  ),
  section(2, '2. Infecciones', ['¿Padece o está en tratamiento actualmente por alguna infección?']),
  section(3, '3. Enfermedades neurológicas', ['Tiene antecedentes familiares de demencia, enfermedades degenerativas, neurológicas o enfermedad de Creutzfeldt-Jakob']),
  section(4, '4. Hormona del crecimiento', ['¿Ha recibido hormona de crecimiento o gonadotropina derivada de extracto de pituitaria?']),
  section(5, '5. Drogas', ['¿Ha usado drogas de aplicación nasal?', '¿Ha usado drogas de aplicación intravenosa?']),
  section(6, '6. Contactos sexuales', [
    'a. SIDA o prueba serológica positiva a VIH',
    'b. ¿Ha tenido relaciones sexuales con personas de riesgo para contraer enfermedades transmisibles por esta vía?',
    'c. Hepatitis o pruebas serológicas positivas a hepatitis B o C',
    'd. Donadores remunerados de sangre (por paga)',
    'e. Drogadictos',
    'f. Personas con tatuajes, acupuntura o perforaciones',
  ]),
  section(7, '7. Infecciones de transmisión sexual', ['¿Usted ha estado en tratamiento por alguna infección de transmisión sexual en el último año?']),
  section(8, '8. Vacuna hepatitis B', ['¿Ha recibido vacuna para hepatitis B?'], { detalle: 'Fecha de aplicación' }),
  section(
    9,
    '9. En los últimos 12 meses',
    [
      'a. ¿Se ha realizado tatuajes, perforaciones, acupuntura o incisiones o quemaduras en la piel con fines decorativos o estéticos?',
      'b. Ha estado preso(a) por más de 72 hrs en instituciones penales o recluido en hospitales para enfermos mentales',
      'c. ¿Ha convivido con personas con hepatitis B o C?',
      'd. ¿Ha recibido alguna vacuna durante el embarazo a excepción de toxoide tetánico, influenza o Covid 19?',
      'e. ¿Ha recibido transfusiones de sangre o algún derivado de la sangre?',
      'f. ¿Ha recibido trasplantes de órganos o células madre o células mesenquimales alogénicas?',
      'g. ¿Consume alcohol a manera de abuso?',
      'h. ¿Ha tenido contacto accidental con sangre o secreciones potencialmente contagiosas o accidentes?',
    ],
    { intro: 'Especificar si en los últimos 12 meses usted:' },
  ),
  section(10, '10. Tratamientos', ['¿En los últimos 6 meses ha recibido tratamiento o cirugía por alguna enfermedad?']),
  section(11, '11. Violación', ['¿Ha sido víctima de violación?'], { detalle: 'Fecha y atención recibida' }),
  section(12, '12. Donador de sangre', ['¿Ha sido rechazado(a) como donador(a) de sangre?'], { detalle: 'Fecha y motivo del rechazo' }),
  section(13, '13. Vacuna rabia', ['¿En el último año ha sido mordido(a) por un animal con sospecha de rabia o ha sido vacunado(a) contra la rabia?']),
  section(14, '14. Residencia en el extranjero', ['¿En los últimos tres años ha vivido por más de tres meses fuera de México?'], { detalle: 'País, periodo y motivo' }),
  section(15, '15. Residencia en Reino Unido', ['¿Vivió en el Reino Unido entre 1980 y 1996 con una estancia mayor a un año?'], { detalle: 'Periodo de estancia' }),
  section(16, '16. Durante el embarazo actual ha padecido', ['a. Zika', 'b. Chikungunya', 'c. Dengue'], { soloMadre: true }),
  section(
    17,
    '17. COVID-19',
    [
      '¿Ha presentado infección por SARS-CoV2 o enfermedad COVID-19 durante el embarazo?',
      '¿Ha presentado una prueba confirmatoria a SARS-CoV2 en el embarazo?',
      '¿Ha estado en contacto directo durante el último trimestre de su embarazo con alguna persona con COVID-19?',
    ],
    { soloMadre: true, detalle: '¿En qué fecha? ¿Qué síntomas presentó? Describa' },
  ),
  section(
    18,
    '18. Uso de fármacos de importancia',
    [
      'a. Acitretina en los últimos 36 meses',
      'b. Tamoxifeno en los últimos 18 meses',
      'c. Dutasterida en los últimos 6 meses',
      'd. Finasterida, Isotretionina, Tetraciclina, Tretionina, Talidomida en los últimos 6 meses',
      'e. Fármacos de origen humano como "Factor de Transferencia" en los últimos 12 meses',
    ],
    { intro: '¿Ha utilizado los siguientes medicamentos en los periodos de tiempo que se indican?', detalle: 'Fecha y motivo de uso' },
  ),
];

export const BLOOD_GROUPS = ['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'] as const;

/** Sections that apply to this titular. */
export function sectionsFor(titular: 't1' | 't2'): HcSection[] {
  return HC_SECTIONS.filter((s) => titular === 't1' || !s.soloMadre);
}

export interface HcAnswer {
  r: 'Sí' | 'No';
  d?: string;
}

/**
 * Validates answers for a titular: every applicable question answered (No by default is sent
 * explicitly by the client), each "Sí" explained. Returns the clean map, or the problems.
 */
export function validateAnswers(titular: 't1' | 't2', raw: unknown): { answers: Record<string, HcAnswer>; afirmativas: number } | string[] {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const answers: Record<string, HcAnswer> = {};
  const errors: string[] = [];
  let afirmativas = 0;
  for (const s of sectionsFor(titular)) {
    for (const q of s.preguntas) {
      const a = (input[q.id] ?? {}) as Record<string, unknown>;
      const r = a.r === 'Sí' ? 'Sí' : 'No';
      if (r === 'Sí') {
        const d = typeof a.d === 'string' ? a.d.trim().slice(0, 1000) : '';
        if (!d) errors.push(`${s.titulo} · ${q.texto}: explica la respuesta afirmativa.`);
        answers[q.id] = { r, d };
        afirmativas += 1;
      } else {
        answers[q.id] = { r: 'No' };
      }
    }
  }
  return errors.length ? errors : { answers, afirmativas };
}
