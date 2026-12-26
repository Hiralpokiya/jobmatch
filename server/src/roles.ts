// Sorts a job title into one role category ("Software Engineering", "Sales & BD", ...).
// The FIRST pattern that matches wins, so order matters: "Firmware Engineer" must hit Hardware
// before Software, and "Data Product Manager" must hit Product before Data.

export const ROLE_CATEGORIES = [
  "Software Engineering",
  "Data Engineering & Analytics",
  "Data Science & ML",
  "Design (UX/UI)",
  "Product Management",
  "Security",
  "IT Operations",
  "Hardware & Electrical",
  "Mechanical Engineering",
  "Operations & Supply Chain",
  "Finance & Accounting",
  "Consulting",
  "Marketing",
  "Sales & BD",
  "Customer Support",
  "Human Resources",
  "Legal",
  "Other",
] as const;
export type RoleCategory = (typeof ROLE_CATEGORIES)[number];

export const DEFAULT_ROLES: RoleCategory[] = ["Software Engineering", "Data Engineering & Analytics", "Data Science & ML"];

const RULES: [RoleCategory, RegExp][] = [
  ["Hardware & Electrical", /\b(firmware|signal integrity|hardware|asic|fpga|kernel|embedded|electrical|silicon|pcb|rf engineer)\b/i],
  ["Mechanical Engineering", /\b(mechanical|thermal engineer|manufacturing engineer|materials engineer)\b/i],
  ["Product Management", /\b(product manager|product owner|program manager|product lead)\b/i],
  ["Data Science & ML", /\b(machine learning|ml|data scien\w*|deep learning|nlp|computer vision|llm|ai engineer|ai research|applied scientist|research scientist)\b/i],
  ["Data Engineering & Analytics", /\b(data engineer\w*|analytics engineer|data analyst|business intelligence|bi analyst|bi developer|analytics|data platform|etl|database engineer)\b/i],
  ["Design (UX/UI)", /\b(designer|ux|user research\w*)\b/i],
  ["Security", /\b(security|appsec|infosec|cyber)\b/i],
  ["IT Operations", /\b(it support|it specialist|it engineer|it operations|help ?desk|desktop support|system administrator|sysadmin|network engineer)\b/i],
  ["Software Engineering", /\b(software|developer|full[- ]?stack|front[- ]?end|back[- ]?end|web|qa|quality engineer|sdet|test engineer|support engineer|platform|devops|site reliability|sre|mobile|ios|android|infrastructure engineer|cloud engineer|member of technical staff)\b/i],
  ["Operations & Supply Chain", /\b(operations|supply chain|logistics|procurement|fulfillment)\b/i],
  ["Finance & Accounting", /\b(finance|financial|accountant|accounting|tax|treasury|controller|fp&a|audit\w*)\b/i],
  ["Consulting", /\bconsult\w*/i],
  ["Marketing", /\b(marketing|growth|brand|content|seo|communications)\b/i],
  ["Sales & BD", /\b(sales|account executive|account manager|business development|bdr|sdr|partnerships?)\b/i],
  ["Customer Support", /\b(customer support|customer success|support specialist|customer experience)\b/i],
  ["Human Resources", /\b(recruit\w*|talent|people ops|people partner|human resources|hr)\b/i],
  ["Legal", /\b(legal|counsel|attorney|paralegal|compliance)\b/i],
];

export function roleOf(title: string): RoleCategory {
  for (const [category, pattern] of RULES) if (pattern.test(title)) return category;
  return "Other";
}
