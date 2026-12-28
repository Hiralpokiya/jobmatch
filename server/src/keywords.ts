// Finds known skills/tools in text, so we can compare a resume with a job description.
// Each skill has a display name and a pattern that catches the usual spellings.

export const SKILLS: [string, RegExp][] = [
  // languages
  ["JavaScript", /\bjavascript\b|\bes6\b/i],
  ["TypeScript", /\btypescript\b/i],
  ["Python", /\bpython\b/i],
  ["Java", /\bjava\b(?!\s*script)/i],
  ["Go", /\bgolang\b|\bgo\b(?=\s*(,|\/|and|or|\)|developer|engineer|services|programming))/i],
  ["C++", /\bc\+\+/i],
  ["C#", /\bc#|\.net\b/i],
  ["Rust", /\brust\b/i],
  ["Ruby", /\bruby\b/i],
  ["Kotlin", /\bkotlin\b/i],
  ["Swift", /\bswift\b/i],
  ["Scala", /\bscala\b/i],
  ["PHP", /\bphp\b/i],
  ["SQL", /\bsql\b/i],
  ["HTML", /\bhtml5?\b/i],
  ["CSS", /\bcss3?\b/i],
  ["Bash", /\bbash\b|\bshell scripting\b/i],
  // frontend
  ["React", /\breact(\.js|js)?\b(?!\s*native)/i],
  ["React Native", /\breact native\b/i],
  ["Next.js", /\bnext\.?js\b/i],
  ["Vue", /\bvue(\.js)?\b/i],
  ["Angular", /\bangular\b/i],
  ["Redux", /\bredux\b/i],
  ["Tailwind CSS", /\btailwind\b/i],
  ["Vite", /\bvite\b/i],
  // backend
  ["Node.js", /\bnode(\.js|js)?\b/i],
  ["Express.js", /\bexpress(\.js)?\b/i],
  ["Django", /\bdjango\b/i],
  ["Flask", /\bflask\b/i],
  ["FastAPI", /\bfastapi\b/i],
  ["Spring", /\bspring( boot)?\b/i],
  ["GraphQL", /\bgraphql\b/i],
  ["REST APIs", /\brest(ful)?\b(\s*apis?)?/i],
  ["gRPC", /\bgrpc\b/i],
  ["Microservices", /\bmicro-?services\b/i],
  ["JWT", /\bjwt\b/i],
  ["OAuth", /\boauth\b/i],
  // data
  ["PostgreSQL", /\bpostgres(ql)?\b/i],
  ["MySQL", /\bmysql\b/i],
  ["MongoDB", /\bmongo(db)?\b/i],
  ["Redis", /\bredis\b/i],
  ["DynamoDB", /\bdynamodb\b/i],
  ["Snowflake", /\bsnowflake\b/i],
  ["BigQuery", /\bbigquery\b/i],
  ["Spark", /\b(apache )?spark\b|\bpyspark\b/i],
  ["Kafka", /\bkafka\b/i],
  ["Airflow", /\bairflow\b/i],
  ["dbt", /\bdbt\b/i],
  ["ETL", /\betl\b|\belt\b/i],
  ["Data pipelines", /\bdata pipelines?\b/i],
  ["Pandas", /\bpandas\b/i],
  ["NumPy", /\bnumpy\b/i],
  ["Power BI", /\bpower ?bi\b/i],
  ["Tableau", /\btableau\b/i],
  ["pgvector", /\bpgvector\b/i],
  ["Elasticsearch", /\belastic ?search\b/i],
  // AI
  ["Machine learning", /\bmachine learning\b/i],
  ["LLMs", /\bllms?\b|\blarge language models?\b/i],
  ["RAG", /\brag\b|retrieval[- ]augmented/i],
  ["OpenAI API", /\bopenai\b/i],
  ["PyTorch", /\bpytorch\b/i],
  ["TensorFlow", /\btensorflow\b/i],
  // cloud & tools
  ["AWS", /\baws\b|amazon web services/i],
  ["GCP", /\bgcp\b|google cloud/i],
  ["Azure", /\bazure\b/i],
  ["Docker", /\bdocker\b/i],
  ["Kubernetes", /\bkubernetes\b|\bk8s\b/i],
  ["Terraform", /\bterraform\b/i],
  ["CI/CD", /\bci\/cd\b|\bcontinuous (integration|delivery|deployment)\b/i],
  ["GitHub Actions", /\bgithub actions\b/i],
  ["Git", /\bgit\b(?!hub|lab)/i],
  ["Linux", /\blinux\b/i],
  ["Vercel", /\bvercel\b/i],
  // practices
  ["Unit testing", /\bunit tests?(ing)?\b|\btest-driven\b|\btdd\b/i],
  ["Jest", /\bjest\b/i],
  ["Vitest", /\bvitest\b/i],
  ["Cypress", /\bcypress\b/i],
  ["Playwright", /\bplaywright\b/i],
  ["Agile", /\bagile\b|\bscrum\b/i],
  ["System design", /\bsystem design\b|\bdistributed systems?\b/i],
  ["Data structures & algorithms", /\bdata structures\b|\balgorithms\b/i],
  ["Object-oriented design", /\bobject[- ]oriented\b|\bOOP\b|\bOOD\b/i],
  ["Design patterns", /\bdesign patterns?\b/i],
  ["UML", /\bUML\b|unified modeling language/i],
  ["Accessibility", /\baccessibility\b|\bWCAG\b|\ba11y\b/i],
  ["Responsive design", /\bresponsive (design|web|ui|layouts?)\b/i],
  ["Figma", /\bfigma\b/i],
  ["Performance optimization", /\bperformance (optimi[sz]ation|tuning)\b/i],
  ["Caching", /\bcach(e|ing)\b/i],
  ["Security", /\bsecure coding\b|\bapplication security\b|\bOWASP\b/i],
];

export function extractSkills(text: string): string[] {
  return SKILLS.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
}

export interface KeywordReport {
  matched: string[]; // in the job AND on your resume
  missing: string[]; // in the job, NOT on your resume (gaps: never add these unless you really have them)
  coverage: number;  // matched / skills in the job, 0..1 (0 if the job lists none we know)
}

// Skills found in a text, remembered by text (the same job text is checked on every page load).
const skillsCache = new Map<string, string[]>();
export function cachedSkills(text: string): string[] {
  let found = skillsCache.get(text);
  if (!found) {
    if (skillsCache.size > 30_000) skillsCache.clear(); // bounded: a few collections' worth
    found = extractSkills(text);
    skillsCache.set(text, found);
  }
  return found;
}

// Like keywordReport, when you already have the resume's skills (rank all jobs: read the resume once).
export function reportFromSkills(have: Set<string>, jobText: string): KeywordReport {
  return reportFromList(have, cachedSkills(jobText));
}

// Same, from the job's skills already read once (the server keeps them per job).
export function reportFromList(have: Set<string>, wanted: string[]): KeywordReport {
  const matched = wanted.filter((s) => have.has(s));
  const missing = wanted.filter((s) => !have.has(s));
  return { matched, missing, coverage: wanted.length ? Number((matched.length / wanted.length).toFixed(2)) : 0 };
}

export function keywordReport(resume: string, job: string): KeywordReport {
  const have = new Set(cachedSkills(resume));
  const wanted = cachedSkills(job);
  const matched = wanted.filter((s) => have.has(s));
  const missing = wanted.filter((s) => !have.has(s));
  return { matched, missing, coverage: wanted.length ? Number((matched.length / wanted.length).toFixed(2)) : 0 };
}
