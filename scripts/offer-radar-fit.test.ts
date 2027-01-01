import assert from 'node:assert/strict';
import test from 'node:test';
import { jobTermLabels } from '@/lib/cv-optimization/facts';
import { assessFit, fitCandidate, fitOrder, frequentGaps } from '@/lib/offer-radar/fit';
import { publicationTime, recentPublication } from '@/lib/offer-radar/posting';
import { detectRequirements, publicRequirements } from '@/lib/offer-radar/requirements';

test('last 24 hours need a zoned instant, never a guessed local day, future date or exact 24h boundary', () => {
  const now = new Date('2026-12-29T11:00:00Z');
  for (const raw of ['2026-12-29', '2026-12-29T10:00', '2026-02-31T12:00Z', null]) assert.equal(publicationTime(raw), null);
  for (const raw of ['2026-12-28T12:00:00+01:00', '2026-12-29T11:00:01Z']) assert.equal(recentPublication(publicationTime(raw), now), false);
  assert.equal(recentPublication(publicationTime('2026-12-28T12:00:01+01:00'), now), true);
});

// Short excerpts from public jobs in Spain, checked in December 2026 and January 2027. Never fetch during CI.
const examples = [
  { url: 'https://www.tecnoempleo.com/desarrollador-full-stack-java-angular-michael-page/typescript-spring-boot/rf-e2bd1930e21e731cb442',
    title: 'Desarrollador/a Full Stack', excerpt: 'Nivel de inglés mínimo C1.', years: null, english: 'c1' },
  { url: 'https://www.tecnoempleo.com/java-developer-spring-boot-3-webflux-cas-training/springboot-reactiva/rf-48901002c2f9d31a6642',
    title: 'Java Developer', excerpt: 'Java: mínimo 6 años de experiencia, preferiblemente con Java 17 o superior.', years: 6, english: null },
  { url: 'https://www.joppy.me/es/companies/seidor/e100bbe7-be09-46e0-96b6-d0f7e84e78f2',
    title: 'Arquitecto/a .NET', excerpt: '4 años de desarrollo y al menos 2 años en tareas de arquitectura. Inglés mínimo B2.', years: 4, english: 'b2' },
  { url: 'https://www.tecnoempleo.com/partnerships-channel-sales-manager-hays/saas-cloud/rf-ce0311d182f2c3b7034a',
    title: 'Partnerships & Channel Sales Manager', excerpt: 'Mínimo 3 años de experiencia en ventas B2B SaaS. Español e inglés fluidos.', years: 3, english: 'c1' },
  { url: 'https://ailylabs.jobs.personio.de/job/2948295', title: 'Data Engineer',
    excerpt: '4–6+ years of relevant experience', years: 4, english: null },
  { url: 'https://tmhcc.wd108.myworkdayjobs.com/External/job/Spain---Barcelona/Senior-Software-Engineer-AI_2026-1168-2',
    title: 'Senior Software Engineer AI', excerpt: 'At least 6 years of experience in software, cloud, data/AI engineering, including at least 3 years of hands-on AI software delivery.', years: 6, english: null },
  { url: 'https://ultralytics.jobs.personio.de/job/1874062', title: 'Engineer',
    excerpt: '7+ years experience with Python.', years: 7, english: null },
  { url: 'https://personio.jobs.personio.de/job/2928129', title: 'Sales',
    excerpt: 'our growing Go-to-Market — Sales department. After 2 and 4 years', years: null, english: null },
  { url: 'https://ravenpack.teamtailor.com/jobs/8483717-senior-backend-engineer-structured-data', title: 'Senior Backend Engineer',
    excerpt: 'With 20 years of experience … for financial services, we empower our clients …\n5+ years of experience in software engineering.', years: 5, english: null },
  { url: 'https://jobs.telefonica.com/job/MADRID-TDS_T%C3%A9cnico-de-Soporte-de-Software/1459277333/', title: 'Soporte de software',
    excerpt: 'Entre 2 y 5 años de experiencia en soporte técnico de aplicaciones.', years: 2, english: null },
];
for (const example of examples) test('public job requirements · ' + new URL(example.url).hostname, () => {
  const result = detectRequirements(example.title, example.excerpt);
  assert.equal(result.english, example.english);
  assert.equal(result.minYears, example.years);
});

const candidate = (text = 'TypeScript Node.js Docker', profile = {}) => fitCandidate({
  radarPreferences: { maxEnglish: 'B2' }, experienceYears: 3, preferredLocations: 'Málaga, Murcia', ...profile,
}, { hasBase: !!text, labels: new Set(jobTermLabels(text)) });
const job = (description = '', title = 'Developer', location: string | null = null) => ({
  requirements: detectRequirements(title, description), publicSkills: jobTermLabels(title + ' ' + description), location,
});
const fit = (text: string, title?: string) => assessFit(candidate(), job(text, title));

test('English limits apply only to required English, never the advert language or another language', () => {
  for (const text of ['English C1', 'C2 en inglés', 'Fluent in English', 'Fluidez en inglés', 'English native speaker',
    'Inglés bilingüe', 'English bilingual', 'Inglés fluido, alemán B2', 'German B2, English C1', 'English C1 required, German C2 preferred', 'English C1, Python is a plus']) {
    assert.deepEqual(fit(text).excluded, ['english'], text);
  }
  for (const text of ['English B2, Spanish C2', 'English C1 preferred', 'English classes C1', 'English or German C2',
    'Inglés fluido valorable', 'English B2/C1', 'Fluent English (B2)', 'Nice to have:\nEnglish C1', 'React Native. English B2.',
    'We use English every day', 'C1 de alemán e inglés B2', 'Inglés C1 no requerido', 'Native English not necessary',
    'React Native, English B2', 'Go-To-Market and Native apps', 'English B2 required, C1 preferred']) assert.deepEqual(fit(text).excluded, [], text);
  const c1 = candidate('Vue', { radarPreferences: { maxEnglish: 'c1' } });
  assert.deepEqual(assessFit(c1, job('English C1')).excluded, []);
  assert.deepEqual(assessFit(c1, job('English C2')).excluded, ['english']);
  assert.deepEqual(assessFit(candidate('SQL', { radarPreferences: {}, englishLevel: 'B1' }), job('English C1')).excluded, []);
  assert.deepEqual(assessFit(candidate('SQL', { curationCriteria: 'Descarta inglés B2 obligatorio' }), job('English B2')).excluded, ['english']);
});

test('requirements survive adjacent preferences in either order and shared language levels', () => {
  for (const sentence of [
    'Fluent in English is a must, German a nice-to-have.', 'Inglés: nivel C1 imprescindible y alemán opcional',
    'English and Spanish fluent', 'Inglés y español nivel C1', 'English, written and spoken, C1',
    'English C1 required and Python is a plus', 'Se valorará francés, inglés C1 obligatorio',
    'A plus: Java, but English C1 is a must.', 'Inglés hablado y escrito C1', 'Fluent in English, native in Spanish',
  ]) assert.equal(job(sentence).requirements.english, 'c1', sentence);
  for (const sentence of ['Fluent German and English B2', 'English B2 and Spanish C1',
    'Se valorará inglés C1, francés B2 obligatorio', 'English or Spanish fluent', 'English B2 and optionally German C2',
    'Nice-to-haves:\nEnglish C1\nGo', 'Requisitos\n- Docker\nDeseable:\n- Inglés C1\n- Java',
    'Requisitos valorables\nPython\nInglés nativo', 'English B2, C1 preferred', 'Nice to have: Python and 4 years of experience',
    'Deseable: Java, inglés C1 y Docker', 'Valorable conocimiento de Go y experiencia de 5 años']) {
    assert.deepEqual(fit(sentence).excluded, [], sentence);
  }
  assert.deepEqual(fit('Go is a plus, Python is required.').excluded, ['stack']);
  assert.deepEqual(fit('Experiencia de 5+ años en Java y Spring Boot, JavaScript opcional').excluded, ['experience', 'stack']);
  assert.deepEqual(fit('Requisitos deseables:\nJava\nRequisitos mínimos:\nCOBOL').excluded, ['stack']);
  assert.deepEqual(job('Java is a bonus, Python is mandatory').requirements.primary, ['Python']);
  assert.deepEqual(job('El candidato debe dominar Python').requirements.primary, ['Python']);
});

test('written proficiency is a language requirement, the language of a document is not', () => {
  for (const text of ['Good written English (C1)', 'English C1 (written and verbal)', 'Fluent verbal and written English',
    'Inglés escrito C1', 'Nivel de inglés C1 a nivel oral y escrito', 'Inglés escrito fluido']) {
    assert.equal(job(text).requirements.english, 'c1', text);
  }
  for (const text of ['This job posting is written in English', 'CV must be written in English',
    'Anuncio escrito en inglés', 'Inglés escrito C1 deseable', 'Written English C1 is a plus']) {
    assert.equal(job(text).requirements.englishRequired, false, text);
  }
});

test('mandatory stacks survive an adjacent preference but negation is respected', () => {
  for (const text of ['El puesto requiere Python', 'Esta vacante exige Python', 'Es necesario dominar Python',
    'This role requires Python', 'We require Python', 'Python is a must, ideally Go', 'Python required / Java nice to have']) {
    assert.deepEqual(job(text).requirements.primary, ['Python'], text);
  }
  for (const text of ['This role does not require Python', 'Python is not a requirement', 'We do not require Java',
    'El puesto no exige Python', 'No es necesario saber Python', 'Idealmente Python', 'Ideally, you have Python experience']) {
    assert.deepEqual(job(text).requirements.primary, [], text);
  }
});

test('dominant stacks differ from incidental mentions, alternatives and similar words', () => {
  for (const title of ['Java / Spring Boot', 'Programador/a Java/Spring Boot (H/M)', 'Backend Engineer Go', 'Golang developer', 'Senior ASP.NET', 'COBOL', 'Python']) {
    assert.deepEqual(fit('', title).excluded, ['stack'], title);
  }
  for (const clause of ['Imprescindible Spring Boot', 'Python es obligatorio', 'You must have Go experience', 'Se requiere Python como lenguaje principal',
    'Lenguaje principal: COBOL', 'Experiencia obligatoria en SpringBoot', 'Required: Python, Java optional', '5 años de experiencia en Python']) {
    assert.ok(fit(clause).excluded.includes('stack'), clause);
  }
  for (const text of ['Preferiblemente Python', 'Python is a plus', 'Python is not required', 'Go-to-Market', 'Go-To-Market', 'Go-Live', 'Se valora Java',
    'Python no es un requisito', 'Python is a bonus', 'Python no requerido',
    'Must have JavaScript', 'Experience with Java or TypeScript is required', 'Go live', 'example.net', 'Requisitos deseables\nJava']) {
    assert.deepEqual(fit(text).excluded, [], text);
  }
  assert.deepEqual(jobTermLabels('Go-to-Market Java script example.net'), []);
  assert.deepEqual(assessFit(candidate('C# SQL'), job('', 'Senior .NET')).excluded, []);
  assert.deepEqual(assessFit(candidate('Java'), job('Spring Boot obligatorio')).excluded, []);
  assert.deepEqual(assessFit(candidate('TypeScript', { radarPreferences: { strictStack: false } }), job('', 'COBOL')).excluded, []);
});

test('only explicit minimum experience counts, zero is different from unknown', () => {
  assert.deepEqual(fit('4+ years of experience').excluded, ['experience']);
  assert.deepEqual(fit('4+ years as a backend engineer').excluded, ['experience']);
  assert.deepEqual(fit('Experiencia mínima de 4 años').excluded, ['experience']);
  assert.deepEqual(fit('Al menos 5 años como desarrollador').excluded, ['experience']);
  assert.deepEqual(fit('5 years of experience or 2 years with a graduate degree').excluded, []);
  assert.deepEqual(fit('Entre 3 y 5 años de experiencia').excluded, []);
  assert.deepEqual(fit('Más de 3 años de experiencia').excluded, ['experience']);
  for (const text of ['5 years of experience preferred', 'Empresa con 30 años de experiencia', 'Llevamos 20 años en el mercado',
    'Up to 5 years of experience', 'Up to 5 years', '0-5 years of experience', 'We have 10 years of experience', 'Benefits: extra holidays after 5 years']) assert.equal(job(text).requirements.minYears, null, text);
  for (const years of [0, undefined]) {
    const result = assessFit(candidate('', { experienceYears: years }), job('1 año de experiencia'));
    assert.deepEqual(result.excluded, years === 0 ? ['experience'] : []);
  }
});

test('company history, upper bounds and perks are not minimum candidate experience', () => {
  const examples = [
    ['We are looking for a candidate with 5+ years of experience.', 5],
    ['We have an opening for someone with at least 4 years of engineering experience.', 4],
    ['Con más de 20 años de experiencia, buscamos una persona con mínimo 2 años como desarrollador.', 2],
    ['Empresa con 30 años en el mercado busca perfil con 4 años de experiencia.', 4],
    ['An international company with 25 years of experience.', null],
    ['Our team has 15 years of experience in the industry.', null],
    ['Más de 10 años de experiencia en el sector, somos líderes del mercado.', null],
    ['With 20 years of experience in the industry, we are looking for a candidate with 3 years of experience.', 3],
    ['With 8 years of experience, you are ready for a leadership role.', 8],
    ['Con 25 años de experiencia, ofrecemos servicios financieros. Se requieren 3 años de experiencia.', 3],
    ['We have been developing software for over 25 years.', null],
    ['5+ years with Python', 5],
    ['2 years in Python required', 2],
    ['No more than 5 years of professional experience.', null],
    ['Máximo de 5 años de experiencia.', null],
    ['Up to 5 years of experience, minimum 2 years of experience.', 2],
    ['3+ years of experience, plus an extra holiday after 5 years.', 3],
  ] as const;
  for (const [sentence, expected] of examples) assert.equal(job(sentence).requirements.minYears, expected, sentence);
});

test('coverage and exact city bonus keep non-favorites, missing evidence gives no percentage or gaps', () => {
  const local = assessFit(candidate(), job('Docker, TypeScript', 'Engineer', 'Malaga, España'));
  const other = assessFit(candidate(), job('Docker, TypeScript', 'Engineer', 'Murciana'));
  assert.equal(local.score, 100);
  assert.equal(other.score, 95);
  assert.deepEqual(other.excluded, []);
  assert.deepEqual([other, local].sort(fitOrder), [local, other]);
  for (const cv of ['', 'No recognizable labels']) {
    const result = assessFit(candidate(cv), job('Python required', 'Engineer', 'Murcia'));
    assert.deepEqual([result.score, result.excluded, result.missing], [null, [], []]);
  }
  assert.equal(assessFit(candidate(), job()).score, null);
  const mixed = assessFit(candidate(), job('Docker Rust Go SQL Excel'));
  assert.deepEqual(frequentGaps([mixed, { missing: ['Rust', 'Go', 'Rust'] }]),
    [{ name: 'Go', count: 2 }, { name: 'Rust', count: 2 }, { name: 'Excel', count: 1 }]);
});

test('unknown or expired evidence is cleared and public signals cannot persist free text', () => {
  const detail = { title: 'Java', description: 'SENTINEL • English C2 • 4 years experience' };
  for (const status of ['unknown', 'expired', 'active'] as const) {
    const result = publicRequirements({ check: { status, reason: 'posting', checkedAt: new Date().toISOString() }, detail });
    if (status === 'active') assert.deepEqual(result, { minYears: 4, english: 'c2', englishRequired: true, primary: ['Java'] });
    else assert.equal(result, null);
  }
});
