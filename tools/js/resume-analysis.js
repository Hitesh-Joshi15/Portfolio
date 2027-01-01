// Pure logic for the resume and job-match checker: no DOM, no network. Every score is a transparent heuristic.

export const WEIGHTS = { keywords: 40, semantic: 35, structure: 25 };
export const SIMILARITY = { low: 0.25, high: 0.6, strong: 0.5, partial: 0.35 };
export const LONG_BULLET_WORDS = 35;

const LEVEL_RANK = { preferred: 0, standard: 1, required: 2 };
const SKILL_WEIGHT = { required: 2, standard: 1.5, preferred: 1 };
const REQUIREMENT_WEIGHT = { required: 1.5, standard: 1, preferred: 0.6 };
const MAX_REQUIREMENTS = 25;
const MAX_UNITS = 160;
const EVIDENCE_SECTIONS = new Set(['experience', 'projects', 'summary', 'header', 'certifications']);

/* ---------- Skills dictionary ---------- */
// category|Name|alias|alias. "=" makes an alias case sensitive, "~" is a raw regular expression. A "|" inside parentheses or [] belongs to the regex.
// Short or ambiguous names (AI, ML, Go, R, C...) only match their explicit aliases.
const CASE_SENSITIVE_NAMES = new Set(['AI', 'ML', 'BI', 'QA', 'Go', 'R', 'C', 'HR']);

const SKILL_DATA = [
    'lang|JavaScript|js|ecmascript|es6|es2015',
    'lang|TypeScript|=TS',
    'lang|Python',
    'lang|Java',
    'lang|C#|csharp|c sharp',
    'lang|C++|cpp',
    'lang|C|c programming|ansi c|embedded c',
    'lang|Go|golang|=~Go(?![\\s-]+(?:to|for|the|above|beyond|live|ahead|back|green)\\b)',
    'lang|Rust',
    'lang|Ruby',
    'lang|PHP',
    'lang|Swift|=Swift',
    'lang|Kotlin',
    'lang|Scala',
    'lang|R|r programming|r language|rstudio',
    'lang|MATLAB',
    'lang|Perl',
    'lang|Bash|shell scripting|shell scripts|bash scripting',
    'lang|PowerShell',
    'lang|SQL|t-sql|pl/sql|plsql|transact-sql',
    'lang|Dart',
    'lang|Objective-C',
    'lang|VBA|visual basic for applications',
    'lang|COBOL',
    'lang|Groovy',
    'lang|Haskell',
    'lang|Elixir',
    'web|React|~react(?:\\.?js)?(?![\\s-]+native)',
    'web|Angular|angularjs|angular.js',
    'web|Vue|vue.js|vuejs',
    'web|Svelte|sveltekit',
    'web|Next.js|nextjs',
    'web|Redux',
    'web|jQuery',
    'web|HTML|html5',
    'web|CSS|css3',
    'web|Sass|scss',
    'web|Tailwind CSS|tailwind|tailwindcss',
    'web|Bootstrap',
    'web|Webpack',
    'web|Vite',
    'web|Responsive Design|responsive web design|mobile-first',
    'web|Accessibility|wcag|a11y|section 508',
    'web|Material UI|mui',
    'web|Storybook',
    'web|WebSockets|websocket',
    'web|PWA|progressive web apps',
    'web|D3.js|d3',
    'web|Three.js|threejs',
    'web|Front-End Development|frontend|front end|front-end',
    'web|Full-Stack Development|full stack|full-stack|fullstack',
    'backend|Node.js|nodejs|node js',
    'backend|Express|express.js|expressjs',
    'backend|Django',
    'backend|Flask',
    'backend|FastAPI',
    'backend|Spring Boot|springboot|spring framework|spring mvc',
    'backend|.NET|dotnet|.net core|asp.net',
    'backend|Ruby on Rails',
    'backend|Laravel',
    'backend|NestJS',
    'backend|Microservices|microservice architecture',
    'backend|REST APIs|restful|rest api|=REST',
    'backend|GraphQL',
    'backend|gRPC',
    'backend|Kafka|apache kafka',
    'backend|RabbitMQ',
    'backend|Message Queues|message queue|message broker|sqs|pubsub|pub/sub',
    'backend|Redis',
    'backend|Celery',
    'backend|OAuth|oauth2|jwt|single sign-on|sso',
    'backend|Serverless',
    'backend|API Design|api development|api design',
    'backend|Event-Driven Architecture|event driven',
    'backend|Hibernate',
    'backend|Entity Framework',
    'backend|Swagger|openapi',
    'backend|Back-End Development|backend|back end|back-end',
    'data|NoSQL',
    'data|PostgreSQL|postgres',
    'data|MySQL',
    'data|SQL Server|mssql|microsoft sql server',
    'data|Oracle Database|oracle db|oracle database|oracle sql',
    'data|MongoDB|mongo',
    'data|DynamoDB',
    'data|Cassandra',
    'data|Elasticsearch|elastic search|elk stack',
    'data|Snowflake',
    'data|BigQuery',
    'data|Redshift',
    'data|Databricks',
    'data|Spark|apache spark|pyspark|spark sql|=Spark',
    'data|Hadoop',
    'data|Hive',
    'data|Airflow|apache airflow',
    'data|dbt',
    'data|ETL|elt|data pipelines|data pipeline',
    'data|Data Warehousing|data warehouse',
    'data|Data Modeling|data modelling',
    'data|Data Engineering',
    'data|Pandas',
    'data|NumPy',
    'data|Power BI|powerbi',
    'data|Tableau',
    'data|Looker',
    'data|Excel|=Excel|microsoft excel|ms excel|spreadsheets|pivot tables|vlookup',
    'data|Google Sheets',
    'data|Data Analysis|data analytics|analytics',
    'data|Data Visualization|data visualisation|dashboards',
    'data|Statistics|statistical analysis|statistical modeling|statistical modelling',
    'data|A/B Testing|ab testing|split testing',
    'data|SSIS',
    'data|Business Intelligence|=BI',
    'data|Data Governance',
    'data|Relational Databases|relational database|rdbms|databases',
    'ai|Machine Learning|=ML',
    'ai|Deep Learning',
    'ai|AI|=AI|artificial intelligence',
    'ai|NLP|natural language processing',
    'ai|Computer Vision',
    'ai|TensorFlow',
    'ai|PyTorch',
    'ai|scikit-learn|sklearn|scikit learn',
    'ai|Keras',
    'ai|LLMs|large language models|llm',
    'ai|Generative AI|genai|gen ai',
    'ai|Prompt Engineering',
    'ai|RAG|retrieval augmented generation',
    'ai|Hugging Face|huggingface',
    'ai|OpenCV',
    'ai|MLOps',
    'ai|Feature Engineering',
    'ai|LangChain',
    'ai|Reinforcement Learning',
    'ai|Time Series|time-series forecasting',
    'ai|Recommendation Systems|recommender systems',
    'ai|XGBoost',
    'cloud|AWS|amazon web services',
    'cloud|Azure|microsoft azure',
    'cloud|GCP|google cloud|google cloud platform',
    'cloud|Docker|containerization|containerisation|containerized|containerised',
    'cloud|Kubernetes|k8s|eks|aks|gke',
    'cloud|Terraform',
    'cloud|Ansible',
    'cloud|Jenkins',
    'cloud|GitHub Actions',
    'cloud|GitLab CI',
    'cloud|CI/CD|cicd|ci-cd|ci / cd|continuous integration|continuous delivery|continuous deployment|~\\bci\\b[\\s-]*(?:and|&)[\\s-]*cd',
    'cloud|Linux|ubuntu|unix',
    'cloud|Infrastructure as Code|iac|cloudformation',
    'cloud|Helm',
    'cloud|Prometheus',
    'cloud|Grafana',
    'cloud|Datadog',
    'cloud|Splunk',
    'cloud|AWS Lambda|lambda functions',
    'cloud|EC2',
    'cloud|S3',
    'cloud|Nginx',
    'cloud|Monitoring and Observability|observability|monitoring',
    'cloud|Site Reliability|sre',
    'cloud|Git|version control',
    'cloud|GitHub',
    'cloud|GitLab',
    'cloud|Bitbucket',
    'cloud|Networking|tcp/ip|dns|load balancing|load balancers',
    'cloud|Puppet',
    'cloud|ArgoCD|argo cd',
    'cloud|OpenShift',
    'cloud|Cloud Computing|cloud infrastructure|cloud platforms|cloud services',
    'cloud|DevOps',
    'cloud|Incident Response|on-call|on call|incident management',
    'mobile|Android',
    'mobile|iOS',
    'mobile|Flutter',
    'mobile|React Native',
    'mobile|SwiftUI',
    'mobile|Jetpack Compose',
    'mobile|Xamarin',
    'mobile|Mobile Development|mobile apps|mobile applications',
    'test|Unit Testing|unit tests|unit test',
    'test|Jest',
    'test|Pytest',
    'test|Selenium',
    'test|Cypress',
    'test|Playwright',
    'test|JUnit',
    'test|Test Automation|automated testing|automation testing|automated tests',
    'test|TDD|test-driven development|test driven development',
    'test|QA|=QA|quality assurance',
    'test|Postman',
    'test|Integration Testing|integration tests',
    'test|Performance Testing|load testing|jmeter',
    'test|Manual Testing',
    'test|Appium',
    'test|BDD|cucumber',
    'test|Debugging|troubleshooting',
    'security|Cybersecurity|information security|infosec|cyber security',
    'security|OWASP',
    'security|Penetration Testing|pentesting|pen testing',
    'security|SIEM',
    'security|Encryption',
    'security|Identity and Access Management|iam',
    'security|SOC 2|soc2',
    'security|ISO 27001',
    'security|Vulnerability Management|vulnerability assessment',
    'security|Network Security',
    'security|Compliance|regulatory compliance',
    'security|GDPR',
    'security|HIPAA',
    'security|PCI DSS',
    'security|Risk Management|risk assessment',
    'method|Agile|agile methodologies',
    'method|Scrum',
    'method|Kanban',
    'method|Jira',
    'method|Confluence',
    'method|Project Management|managing projects|project manager',
    'method|Product Management|product manager',
    'method|Product Roadmap|roadmapping',
    'method|Stakeholder Management|stakeholder engagement|stakeholders',
    'method|Requirements Gathering|requirements analysis|business requirements',
    'method|SDLC|software development life cycle|software development lifecycle',
    'method|Waterfall',
    'method|Six Sigma|lean six sigma',
    'method|PMP',
    'method|Code Review|code reviews|pull requests|peer review',
    'method|System Design|software architecture|architecture design|solution architecture',
    'method|Design Patterns',
    'method|OOP|object-oriented programming|object oriented',
    'method|Data Structures|algorithms',
    'method|Technical Documentation|technical writing',
    'method|Figma',
    'method|UX|user experience|=UX',
    'method|UI Design|ui/ux|user interface design',
    'method|Wireframing|prototyping|wireframes',
    'method|User Research',
    'method|Adobe Photoshop|photoshop',
    'method|Slack',
    'domain|Healthcare|health care|clinical',
    'domain|HL7',
    'domain|FHIR',
    'domain|EHR|emr|electronic health records|electronic medical records',
    'domain|Financial Analysis|financial modeling|financial modelling',
    'domain|Budgeting|budget management|budgets|forecasting',
    'domain|Accounting|bookkeeping',
    'domain|QuickBooks',
    'domain|SAP',
    'domain|Salesforce',
    'domain|CRM|customer relationship management',
    'domain|HubSpot',
    'domain|Microsoft Dynamics|dynamics 365',
    'domain|ERP',
    'domain|Supply Chain|logistics|procurement',
    'domain|Inventory Management',
    'domain|Sales|business development|lead generation',
    'domain|Account Management|client relationship|client relationships',
    'domain|Customer Success',
    'domain|Customer Service|customer support|client service',
    'domain|Marketing|digital marketing',
    'domain|SEO|search engine optimization|search engine optimisation',
    'domain|Paid Advertising|google ads|ppc|adwords|paid media|paid search',
    'domain|Content Marketing|content strategy|content creation',
    'domain|Social Media|social media marketing|social media management',
    'domain|Email Marketing|mailchimp|email campaigns',
    'domain|Google Analytics|ga4',
    'domain|Brand Strategy|branding|brand management|brand awareness',
    'domain|Copywriting|copy writing',
    'domain|Market Research|competitive analysis',
    'domain|Campaign Management|marketing campaigns|campaigns',
    'domain|Event Planning|event management',
    'domain|Public Relations|media relations',
    'domain|Recruiting|talent acquisition|recruitment',
    'domain|HR|=HR|human resources',
    'domain|Payroll',
    'domain|Learning and Development|employee training',
    'domain|Contract Management|contract negotiation',
    'domain|Operations Management|business operations',
    'domain|Process Improvement|process optimization|process optimisation',
    'domain|Teaching|curriculum',
    'soft|Communication|~communicat(?:ion|ions|e|es|ed|ing)',
    'soft|Leadership|team lead|led a team|led teams|leading a team|leading teams|people management|managed a team',
    'soft|Teamwork|~collaborat(?:e|es|ed|ing|ion|ive)|cross-functional|team player',
    'soft|Problem Solving|~problem[\\s-]+solv(?:ing|er|e|ed)',
    'soft|Critical Thinking|analytical thinking|analytical skills',
    'soft|Time Management|prioritization|prioritisation|meeting deadlines',
    'soft|Adaptability|~adaptab(?:le|ility)|fast-paced|fast paced',
    'soft|Mentoring|~mentor(?:ing|ed|s)?|coaching',
    'soft|Presentation Skills|public speaking|presenting to|presentations',
    'soft|Attention to Detail|detail-oriented|detail oriented',
    'soft|Creativity|creative thinking',
    'soft|Self-Motivated|self-starter|self-motivated|ownership|initiative',
    'soft|Decision Making|decision-making',
    'soft|Strategic Thinking|strategic planning|strategy',
    'soft|Conflict Resolution',
    'soft|Multitasking|multi-tasking',
    'soft|Interpersonal Skills',
    'soft|Organization|organizational skills|organisational skills',
    'soft|Customer Focus|customer-focused|customer centric|customer-centric',
    'soft|Negotiation|negotiating'
];

const LEFT = '(?<![\\p{L}\\p{N}_.])';
const RIGHT = '(?![\\p{L}_])';

function aliasPattern(alias) {
    if (alias.startsWith('~')) return alias.slice(1);
    let pattern = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '[\\s-]+');
    if (/[a-z]$/i.test(alias) && alias.length >= 4) pattern += '(?:e?s)?';
    return pattern;
}

// Splits on "|" only outside groups and character classes, so raw "~" patterns can contain alternations.
function splitEntry(entry) {
    const parts = [];
    let depth = 0;
    let inClass = false;
    let start = 0;
    for (let i = 0; i < entry.length; i++) {
        const char = entry[i];
        if (char === '\\') i++;
        else if (inClass) inClass = char !== ']';
        else if (char === '[') inClass = true;
        else if (char === '(') depth++;
        else if (char === ')') depth = Math.max(0, depth - 1);
        else if (char === '|' && depth === 0) {
            parts.push(entry.slice(start, i));
            start = i + 1;
        }
    }
    parts.push(entry.slice(start));
    return parts;
}

function buildSkill(entry) {
    const [category, name, ...aliases] = splitEntry(entry);
    const all = CASE_SENSITIVE_NAMES.has(name) ? aliases : [name, ...aliases];
    const insensitive = [];
    const sensitive = [];
    for (const alias of all) {
        const cased = alias.startsWith('=');
        const clean = cased ? alias.slice(1) : alias;
        (cased ? sensitive : insensitive).push(aliasPattern(clean));
    }
    const compile = (list, flags) => (list.length ? new RegExp(`${LEFT}(?:${list.join('|')})${RIGHT}`, flags) : null);
    return { name, category, insensitive: compile(insensitive, 'giu'), sensitive: compile(sensitive, 'gu') };
}

const SKILLS = (() => {
    const merged = new Map();
    for (const entry of SKILL_DATA) {
        const [category, name, ...aliases] = splitEntry(entry);
        const key = `${name}`;
        if (merged.has(key)) merged.get(key).push(...aliases);
        else merged.set(key, [category, name, ...aliases]);
    }
    return [...merged.values()].map(parts => buildSkill(parts.join('|')));
})();

export const SKILL_COUNT = SKILLS.length;

function lineStarts(lines) {
    const starts = [];
    let offset = 0;
    for (const line of lines) {
        starts.push(offset);
        offset += line.length + 1;
    }
    return starts;
}

function lineAt(starts, offset) {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
        const mid = (low + high + 1) >> 1;
        if (starts[mid] <= offset) low = mid;
        else high = mid - 1;
    }
    return low;
}

// Returns Map(skill index -> [{ line, offset, surface }]) for the given list of line texts.
function scanSkills(texts) {
    const joined = texts.join('\n');
    const starts = lineStarts(texts);
    const hits = new Map();
    SKILLS.forEach((skill, index) => {
        for (const pattern of [skill.insensitive, skill.sensitive]) {
            if (!pattern) continue;
            for (const match of joined.matchAll(pattern)) {
                const line = lineAt(starts, match.index);
                if (!hits.has(index)) hits.set(index, []);
                hits.get(index).push({ line, offset: match.index - starts[line], surface: match[0] });
            }
        }
    });
    return hits;
}

/* ---------- Text helpers ---------- */

const MONTHS = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const PRESENT = '(?:present|current|now|till date|to date|ongoing)';
const DATE_TOKEN = `(?:(?:${MONTHS})\\.?,?\\s+\\d{4}|\\d{1,2}[/.-]\\d{4}|\\d{4}[/-](?:0?[1-9]|1[0-2])(?!\\d)|(?:19|20)\\d{2}|${PRESENT})`;
const RANGE_SOURCE = `(${DATE_TOKEN})\\s*(?:-|–|—|\\bto\\b|\\buntil\\b|\\btill\\b)\\s*(${DATE_TOKEN})`;
const BULLET = /^\s*(?:[•●○▪■◦▫‣∙·►➢➤✓✔\uf0b7\uf0a7\uf076]\s*|[*\-–—]\s+|\d{1,2}[.)]\s+)/;

const words = text => text.match(/\S+/g)?.length ?? 0;

function shorten(text, limit = 110, center = 0) {
    const clean = text.replace(/\s+/g, ' ').trim();
    if (clean.length <= limit) return clean;
    const start = Math.max(0, Math.min(center - Math.round(limit / 3), clean.length - limit));
    return `${start > 0 ? '…' : ''}${clean.slice(start, start + limit).trim()}${start + limit < clean.length ? '…' : ''}`;
}

const SUFFIXES = ['ations', 'ation', 'ments', 'ment', 'ings', 'ing', 'ies', 'ied', 'ers', 'er', 'ed', 'es', 's'];

function stem(word) {
    let w = word.toLowerCase();
    for (const suffix of SUFFIXES) {
        if (w.endsWith(suffix) && w.length - suffix.length >= 4 && !(suffix === 's' && w.endsWith('ss'))) {
            w = suffix === 'ies' || suffix === 'ied' ? `${w.slice(0, -suffix.length)}y` : w.slice(0, -suffix.length);
            break;
        }
    }
    return w.length > 4 && w.endsWith('e') ? w.slice(0, -1) : w;
}

/* ---------- Resume parsing ---------- */

const SECTION_HEADINGS = [
    ['summary', /^(?:(?:professional|career|executive|personal) )?(?:summary|profile|objective|statement)(?: of qualifications)?$|^about(?: me)?$|^career objective$/],
    ['experience', /^(?:(?:professional|work|relevant|employment|industry) )?(?:experience|history)(?: and .+)?$|^employment$|^career history$|^internships?$/],
    ['education', /^(?:education|academics?|academic (?:background|qualifications)|educational background|education and (?:training|certifications?))$/],
    ['skills', /^(?:(?:technical|core|key|professional|relevant) )?skills(?: (?:and|&) .+)?$|^(?:technologies|competencies|tech stack|technical proficiency|technical expertise|areas of expertise|tools(?: and technologies)?|core competencies)$/],
    ['projects', /^(?:(?:personal|academic|selected|key|side|notable) )?projects?$/],
    ['certifications', /^(?:certifications?|licenses(?: and certifications)?|courses|training|certificates)$/],
    ['other', /^(?:awards?(?: and .+)?|achievements?|honou?rs|publications?|volunteer(?:ing)?(?: experience)?|interests|hobbies|languages|references|extracurricular(?: activities)?|leadership|activities)$/]
];

const INLINE_HEADING = /^(skills|technical skills|core skills|key skills|summary|professional summary|profile|objective)\s*[:\-–]\s+(\S.*)$/i;

function headingOf(text) {
    if (text.length > 45) return null;
    const normal = text.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!normal || normal.split(' ').length > 6) return null;
    return SECTION_HEADINGS.find(([, pattern]) => pattern.test(normal))?.[0] ?? null;
}

function inlineHeadingOf(text) {
    const match = INLINE_HEADING.exec(text);
    if (!match) return null;
    const section = headingOf(match[1]);
    return section ? { section, rest: match[2] } : null;
}

export function parseResume(text) {
    const lines = [];
    const found = new Set();
    let section = 'header';
    let afterBlank = true;
    for (const rawLine of text.replace(/\r/g, '').split('\n')) {
        const raw = rawLine.replace(/[\u00a0\u2007\u202f]/g, ' ').trim();
        if (!raw) {
            afterBlank = true;
            continue;
        }
        const marker = BULLET.exec(raw);
        const body = (marker ? raw.slice(marker[0].length) : raw).trim();
        if (!body) continue;
        const heading = marker ? null : headingOf(body);
        if (heading) {
            section = heading;
            found.add(heading);
            afterBlank = true;
            continue;
        }
        const inline = marker ? null : inlineHeadingOf(body);
        if (inline) {
            section = inline.section;
            found.add(section);
            lines.push({ text: inline.rest, section, bullet: false });
            afterBlank = false;
            continue;
        }
        const previous = lines.at(-1);
        if (!marker && previous && !afterBlank && previous.section === section && /^[a-z(]/.test(body)) {
            previous.text = `${previous.text} ${body}`;
        } else {
            lines.push({ text: body, section, bullet: Boolean(marker) });
        }
        afterBlank = false;
    }
    return { lines, found, hasHeadings: found.size > 0 };
}

/* ---------- Dates ---------- */

const MONTH_NAMES = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function parseDateToken(token) {
    const text = token.trim();
    if (new RegExp(`^${PRESENT}$`, 'i').test(text)) return { present: true, format: 'present' };
    let match = new RegExp(`^(${MONTHS})\\.?,?\\s+(\\d{4})$`, 'i').exec(text);
    if (match) {
        const name = match[1].toLowerCase();
        const abbreviated = name.length <= 4 && !/^(?:june|july)$/.test(name);
        return { year: Number(match[2]), month: MONTH_NAMES.indexOf(name.slice(0, 3)) + 1, format: name === 'may' ? null : abbreviated ? 'Mon YYYY' : 'Month YYYY' };
    }
    match = /^(\d{1,2})[/.-](\d{4})$/.exec(text);
    if (match) return { year: Number(match[2]), month: Number(match[1]), format: 'MM/YYYY' };
    match = /^(\d{4})[/-](\d{1,2})$/.exec(text);
    if (match) return { year: Number(match[1]), month: Number(match[2]), format: 'YYYY-MM' };
    return { year: Number(text), month: null, format: 'YYYY' };
}

function findRanges(lines) {
    const ranges = [];
    lines.forEach((line, index) => {
        for (const match of line.text.matchAll(new RegExp(RANGE_SOURCE, 'gi'))) {
            ranges.push({ text: match[0], index, start: parseDateToken(match[1]), end: parseDateToken(match[2]) });
        }
    });
    return ranges;
}

function monthValue(date, atEnd, now) {
    if (date.present) return now.getFullYear() * 12 + now.getMonth();
    return date.year * 12 + (date.month ? date.month - 1 : atEnd ? 11 : 0);
}

function checkDates(ranges, now) {
    const formats = [...new Set(ranges.flatMap(({ start, end }) => [start.format, end.format]).filter(format => format && format !== 'present'))];
    const issues = [];
    const reversed = ranges.filter(({ start, end }) => monthValue(end, true, now) < monthValue(start, false, now));
    if (reversed.length) issues.push(`“${reversed[0].text}” ends before it starts.`);
    const future = ranges.filter(({ start }) => !start.present && start.year > now.getFullYear() + 1);
    if (future.length) issues.push(`“${future[0].text}” starts in the future.`);
    const starts = ranges.map(({ start }) => monthValue(start, false, now));
    let order = 'ok';
    if (starts.length >= 2) {
        const descending = starts.every((value, i) => i === 0 || starts[i - 1] >= value);
        const ascending = starts.every((value, i) => i === 0 || starts[i - 1] <= value);
        if (!descending) order = ascending ? 'oldest-first' : 'mixed';
    }
    if (order === 'oldest-first') issues.push('Roles are listed oldest first. Recruiters expect the most recent role at the top.');
    if (order === 'mixed') issues.push('Roles are not in a consistent order. Put the most recent role first.');
    return { formats, issues, consistent: formats.length <= 1, order };
}

/* ---------- Bullets ---------- */

const STRONG_VERBS = new Set(`achieved accelerated administered advised advocated analyzed analysed analyze analyse architected architect assembled assessed audited authored automated automate balanced boosted brought bring build built calculated captured centralized championed coached collaborated collaborate completed composed conceived conducted configured consolidated constructed consulted contributed converted coordinated coordinate created create cut debugged decreased defined delivered deliver demonstrated deployed deploy designed design detected developed develop devised diagnosed directed discovered documented doubled drafted drove drive earned edited eliminated enabled enforced engineered engineer enhanced ensured established estimated evaluated exceeded executed expanded expedited facilitated finalized forecasted formulated founded generated guided headed identified implemented implement improved improve increased influenced initiated innovated inspected installed instituted integrated introduced invented investigated launched launch led lead leveraged maintained maintain managed manage mapped maximized measured mentored mentor migrated minimized modeled modelled modernized monitored negotiated normalized onboarded operated optimized optimised optimize optimise orchestrated organized oversaw oversee owned own partnered performed piloted pioneered planned presented prioritized processed produced programmed prototyped provisioned published raised rebuilt recommended reconciled recruited redesigned reduced reduce refactored refined replaced reported researched resolved restructured retained revamped reviewed revised saved scaled scheduled secured selected served shaped shipped ship simplified solved sourced spearheaded standardized streamlined strengthened supervised surpassed synthesized taught tested trained transformed translated troubleshot tuned unified upgraded validated verified visualized won wrote write`.split(/\s+/));
const STRONG_STEMS = new Set([...STRONG_VERBS].map(stem));
const WEAK_START = /^(?:responsible for|responsibilities (?:include|included|were)|duties (?:include|included|were)|worked (?:on|with|in|as)|helped|helping|assisted|assisting|assist|participated|involved in|tasked with|in charge of|handled|was |were |am |is |be |got |did |do |making)/i;
const VERSION_WORDS = new Set('python java version ver v angular ios android windows http web oauth html css php ruby vue react django rails node ecmascript es tls ssl ipv office excel tensorflow pytorch c s step phase level tier'.split(' '));

function classifyBullet(text) {
    if (WEAK_START.test(text)) return 'weak';
    const first = (text.match(/^[\p{L}'’]+/u)?.[0] ?? '').toLowerCase();
    if (STRONG_VERBS.has(first) || (first.endsWith('ing') && STRONG_STEMS.has(stem(first)))) return 'strong';
    return 'other';
}

function isQuantified(text) {
    const cleaned = text
        .replace(new RegExp(RANGE_SOURCE, 'gi'), ' ')
        .replace(/\b(?:19|20)\d{2}\b/g, ' ')
        .replace(new RegExp(`\\b(?:${MONTHS})\\b`, 'gi'), ' ');
    if (/[%$€£₹]|\bpercent\b/i.test(cleaned)) return true;
    for (const match of cleaned.matchAll(/(?<![\p{L}\d._-])(\d[\d,]*(?:\.\d+)?)(?:\s?(k|m|b|x|kb|mb|gb|tb|ms)\b|(?![\p{L}\d]))/giu)) {
        const value = parseFloat(match[1].replace(/,/g, ''));
        if (!(value >= 2)) continue;
        const before = cleaned.slice(0, match.index).trim().split(/\s+/).at(-1)?.toLowerCase().replace(/[^a-z]/g, '') ?? '';
        if (!VERSION_WORDS.has(before) || match[2]) return true;
    }
    return false;
}

/* ---------- Resume analysis ---------- */

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const LINK = /(?:linkedin\.com|github\.com|gitlab\.com|behance\.net|dribbble\.com|kaggle\.com|medium\.com|stackoverflow\.com|https?:\/\/|www\.)\S*|\b[a-z0-9-]+\.(?:dev|io|me|app|xyz|netlify\.app|vercel\.app|github\.io)\b\S*/i;
const DEGREE = /\b(?:bachelor|master|b\.?\s?sc|m\.?\s?sc|b\.?\s?tech|m\.?\s?tech|b\.?\s?e\b|b\.?a\b|m\.?a\b|mba|ph\.?d|diploma|university|college|institute of technology|degree)\b/i;

function hasPhone(text) {
    for (const match of text.matchAll(/\+?\(?\d[\d\s().-]{7,}\d/g)) {
        const digits = match[0].replace(/\D/g, '');
        if (digits.length < 9 || digits.length > 15) continue;
        const groups = match[0].split(/[^\d]+/).filter(Boolean);
        if (groups.every(group => /^(?:19|20)\d{2}$/.test(group))) continue;
        return true;
    }
    return false;
}

function isRoleHeader(text) {
    return new RegExp(RANGE_SOURCE, 'i').test(text) && words(text) <= 16;
}

function buildUnits(parsed) {
    const units = [];
    parsed.lines.forEach((line, index) => {
        const count = words(line.text);
        const contact = EMAIL.test(line.text) || hasPhone(line.text);
        if (line.section === 'header' && (contact || count < 8)) return;
        const keep = line.bullet ? count >= 3
            : line.section === 'skills' ? count >= 2
            : line.section === 'education' || line.section === 'certifications' ? count >= 3 && !isRoleHeader(line.text)
            : count >= 7 && !isRoleHeader(line.text);
        if (!keep) return;
        const sentences = count > 40 ? line.text.split(/(?<=[.!?])\s+(?=[A-Z])/).filter(part => words(part) >= 4) : [line.text];
        for (const sentence of sentences) units.push({ text: sentence.slice(0, 320), section: line.section, line: index });
    });
    return units.slice(0, MAX_UNITS);
}

function bulletScope(parsed) {
    const inScope = line => !parsed.hasHeadings || line.section === 'experience' || line.section === 'projects';
    const marked = parsed.lines.filter(line => line.bullet && inScope(line));
    if (marked.length >= 3) return marked;
    const prose = parsed.lines.filter(line => inScope(line) && !line.bullet && words(line.text) >= 8 && !isRoleHeader(line.text) && !EMAIL.test(line.text));
    return [...marked, ...prose];
}

function check(id, group, label, max, ratio, detail, fix = '') {
    const points = Math.round(max * Math.max(0, Math.min(1, ratio)) * 10) / 10;
    const status = ratio >= 0.9 ? 'pass' : ratio >= 0.5 ? 'warn' : 'fail';
    return { id, group, label, max, points, status, detail, fix: status === 'pass' ? '' : fix };
}

export function analyzeResume(text, { pages = null, now = new Date() } = {}) {
    const clean = text.replace(/\r/g, '').trim();
    const parsed = parseResume(clean);
    const wordCount = words(clean);
    const pageCount = pages ?? Math.max(1, Math.round((wordCount / 500) * 10) / 10);
    const units = buildUnits(parsed);

    const texts = parsed.lines.map(line => line.text);
    const skillHits = new Map();
    for (const [index, list] of scanSkills(texts)) {
        const skill = SKILLS[index];
        skillHits.set(skill.name, {
            count: list.length,
            surfaces: [...new Set(list.map(hit => hit.surface.toLowerCase()))],
            locations: list.map(hit => ({ section: parsed.lines[hit.line].section, text: shorten(texts[hit.line], 120, hit.offset) }))
        });
    }
    const stems = new Map();
    for (const token of clean.match(/[A-Za-z][A-Za-z0-9+#-]{3,}/g) ?? []) {
        const key = stem(token);
        stems.set(key, (stems.get(key) ?? 0) + 1);
    }

    const scope = bulletScope(parsed);
    const bulletItems = scope.map((line) => {
        const count = words(line.text);
        return { text: line.text, section: line.section, words: count, verb: classifyBullet(line.text), quantified: isQuantified(line.text), long: count > LONG_BULLET_WORDS };
    });
    const bullets = {
        items: bulletItems,
        total: bulletItems.length,
        strong: bulletItems.filter(item => item.verb === 'strong').length,
        weak: bulletItems.filter(item => item.verb === 'weak').length,
        quantified: bulletItems.filter(item => item.quantified).length,
        long: bulletItems.filter(item => item.long).length
    };

    const rangeLines = parsed.hasHeadings && parsed.found.has('experience') ? parsed.lines.filter(line => line.section === 'experience') : parsed.lines;
    const ranges = findRanges(rangeLines);
    const dates = { ranges: ranges.map(range => range.text), ...checkDates(ranges, now) };

    const contact = {
        email: EMAIL.test(clean),
        phone: hasPhone(clean.replace(EMAIL, ' ')),
        link: LINK.test(clean.replace(new RegExp(EMAIL.source, 'gi'), ' '))
    };

    const has = {
        summary: parsed.found.has('summary'),
        experience: parsed.found.has('experience'),
        education: parsed.found.has('education'),
        skills: parsed.found.has('skills')
    };
    const implicit = {
        experience: !has.experience && ranges.length >= 1 && bullets.total >= 2,
        education: !has.education && DEGREE.test(clean),
        skills: !has.skills && /\bskills\b/i.test(clean),
        summary: false
    };

    const checks = [];
    checks.push(check('email', 'Contact details', 'Email address', 10, contact.email ? 1 : 0, contact.email ? 'Found an email address.' : 'No email address found.', 'Add a professional email address at the top of your resume.'));
    checks.push(check('phone', 'Contact details', 'Phone number', 6, contact.phone ? 1 : 0, contact.phone ? 'Found a phone number.' : 'No phone number found.', 'Add a phone number so recruiters can reach you quickly.'));
    checks.push(check('link', 'Contact details', 'Profile link', 4, contact.link ? 1 : 0, contact.link ? 'Found a LinkedIn, GitHub or portfolio link.' : 'No LinkedIn, GitHub or portfolio link found.', 'Add a LinkedIn, GitHub or portfolio link.'));
    for (const [key, label, max, fix] of [
        ['experience', 'Experience section', 10, 'Add a clearly labelled "Experience" section with your roles, dates and bullet points.'],
        ['education', 'Education section', 8, 'Add an "Education" section, even if it is short.'],
        ['skills', 'Skills section', 8, 'Add a "Skills" section listing your tools and technologies.'],
        ['summary', 'Summary section', 4, 'Add a two to three line "Summary" at the top that states your role and strongest skills.']
    ]) {
        const ratio = has[key] ? 1 : implicit[key] ? 0.5 : 0;
        const detail = has[key] ? 'Found.' : implicit[key] ? 'Content is there, but there is no heading for it. Add a heading so scanners can find it.' : 'Not found.';
        checks.push(check(key, 'Sections', label, max, ratio, detail, fix));
    }

    const noBullets = bullets.total === 0;
    const strongRatio = noBullets ? 0 : bullets.strong / bullets.total;
    const weakNames = bulletItems.filter(item => item.verb === 'weak').slice(0, 2).map(item => `“${shorten(item.text, 36)}”`);
    checks.push(check('verbs', 'Bullet points', 'Starts with a strong action verb', 15, noBullets ? 0 : Math.min(1, strongRatio / 0.8),
        noBullets ? 'No bullet points found in your experience.' : `${bullets.strong} of ${bullets.total} bullets start with an action verb${bullets.weak ? `; ${bullets.weak} start with a weak phrase` : ''}. Aim for 80% or more.`,
        noBullets ? 'Write your experience as bullet points that each start with an action verb.' : `Start more bullets with action verbs such as "Built", "Led" or "Reduced"${weakNames.length ? ` instead of ${weakNames.join(' or ')}` : ''}.`));
    const quantifiedRatio = noBullets ? 0 : bullets.quantified / bullets.total;
    checks.push(check('numbers', 'Bullet points', 'Quantified achievements', 15, noBullets ? 0 : Math.min(1, quantifiedRatio / 0.4),
        noBullets ? 'No bullet points found in your experience.' : `${bullets.quantified} of ${bullets.total} bullets contain a number, percentage or amount. Aim for about 40%.`,
        `Add real numbers to more bullets (${bullets.total - bullets.quantified} have none): users, percentages, time saved, money, team size.`));
    checks.push(check('bulletLength', 'Bullet points', `Concise bullets (${LONG_BULLET_WORDS} words or fewer)`, 5, noBullets ? 0 : 1 - Math.min(1, (bullets.long / bullets.total) * 3),
        noBullets ? 'No bullet points found in your experience.' : bullets.long ? `${bullets.long} of ${bullets.total} bullets are longer than ${LONG_BULLET_WORDS} words.` : 'No overly long bullets.',
        `Split or trim the ${bullets.long} bullet${bullets.long === 1 ? '' : 's'} that run over ${LONG_BULLET_WORDS} words. One idea per bullet reads faster.`));
    const lengthRatio = wordCount >= 350 && wordCount <= 850 ? 1 : (wordCount >= 250 && wordCount < 350) || (wordCount > 850 && wordCount <= 1100) ? 0.6 : wordCount > 0 ? 0.2 : 0;
    checks.push(check('length', 'Length', 'Length', 10, lengthRatio,
        `${wordCount.toLocaleString()} words, about ${pageCount} page${pageCount === 1 ? '' : 's'}. One to two pages (roughly 350 to 850 words) is the usual target.`,
        wordCount > 850 ? 'Trim your resume to two pages: cut old or irrelevant roles and keep the strongest bullets.' : 'Add detail about your experience and results: your resume looks short.'));
    const dateRatio = ranges.length === 0 ? 0 : (dates.consistent ? 3 : 1) / 5 + (dates.issues.length === 0 ? 2 / 5 : 0);
    const dateDetail = ranges.length === 0
        ? 'No date ranges such as "Jan 2020 – Mar 2022" found.'
        : `${ranges.length} date range${ranges.length === 1 ? '' : 's'}. ${dates.consistent ? 'One date format is used.' : `Mixed formats: ${dates.formats.join(', ')}.`}${dates.issues.length ? ` ${dates.issues.join(' ')}` : ''}`;
    checks.push(check('dates', 'Dates', 'Dates are consistent', 5, dateRatio, dateDetail,
        ranges.length === 0 ? 'Add a date range such as "Jan 2020 – Mar 2022" to each role.' : `Fix your dates. ${dates.consistent ? '' : 'Use one format everywhere, for example "Jan 2020". '}${dates.issues.join(' ')}`.trim()));

    const score = Math.round(checks.reduce((sum, item) => sum + item.points, 0));
    const weakBullets = bulletItems
        .map((item, order) => ({ ...item, order, badness: (item.verb === 'weak' ? 3 : item.verb === 'other' ? 1 : 0) + (item.quantified ? 0 : 2) + (item.long ? 1 : 0) }))
        .filter(item => item.badness > 0)
        .sort((a, b) => b.badness - a.badness || a.order - b.order)
        .slice(0, 3);

    return { text: clean, words: wordCount, pages: pageCount, parsed, units, skills: skillHits, stems, contact, has, implicit, bullets, weakBullets, dates, checks, score };
}

/* ---------- Job description analysis ---------- */

const JOB_REQUIRED_HEAD = /^(?:requirements?|qualifications?|minimum qualifications|basic qualifications|required(?: skills| qualifications| experience)?|must[- ]haves?|what you(?:'|’)?ll need|what you need|what we(?:'|’)?re looking for|who you are|about you|your profile|you have|you bring|what you bring|skills(?: and experience)?|key skills|essential(?: skills)?|technical skills|experience(?: required)?|ideal candidate|the candidate)$/;
const JOB_PREFERRED_HEAD = /^(?:nice[- ]to[- ]haves?|preferred(?: qualifications| skills| experience)?|bonus(?: points)?|good to have|desirable(?: skills)?|a plus|pluses|extra credit|additional qualifications)$/;
const JOB_DUTIES_HEAD = /^(?:about the (?:role|job|position|opportunity)|the role|your role|role overview|job description|job summary|overview|responsibilit.*|what you(?:'|’)?ll do|what you will do|key responsibilities|duties.*|day[- ]to[- ]day|in this role)$/;
const JOB_SKIP_HEAD = /^(?:about (?:us|the company|our company|the team|our team)|who we are|company overview|our (?:mission|values|culture|story)|why (?:join|work)[a-z ]*|benefits(?: and perks)?|perks(?: and benefits)?|what we offer|compensation(?: and benefits)?|salary(?: range)?|equal opportunity(?: employer)?|how to apply|diversity.*|eeo.*)$/;
const PREFERRED_CUE = /\b(?:preferred|nice to have|a plus|bonus|desirable|ideally|familiarity with|exposure to|an advantage|would be great)\b/i;
const REQUIRED_CUE = /\b(?:required|must|essential|minimum|mandatory|proficien(?:t|cy)|expert(?:ise)?|strong|solid|proven|hands-on|extensive|in-depth|at least)\b|\b\d+\+?\s*years?\b/i;
const BOILERPLATE = /equal opportunity|\beeo\b|apply now|salary|401\s?\(?k|health insurance|medical, dental|paid time off|paid leave|vacation|sponsorship|we offer|join us|reasonable accommodation|background check|\bperks?\b|\bbenefits\b|work authorization/i;

function jobHeadingKind(text) {
    const normal = text.toLowerCase().replace(/[*#_]/g, '').replace(/[:\s]+$/, '').replace(/\s+/g, ' ').trim();
    if (!normal || normal.split(' ').length > 7 || /[.!?]$/.test(normal)) return null;
    if (JOB_PREFERRED_HEAD.test(normal)) return 'preferred';
    if (JOB_REQUIRED_HEAD.test(normal)) return 'required';
    if (JOB_SKIP_HEAD.test(normal)) return 'skip';
    if (JOB_DUTIES_HEAD.test(normal)) return 'standard';
    return null;
}

function lineLevel(text, state) {
    if (PREFERRED_CUE.test(text)) return 'preferred';
    if (REQUIRED_CUE.test(text)) return 'required';
    return state === 'required' || state === 'preferred' || state === 'standard' ? state : 'standard';
}

function jobLines(text) {
    const lines = [];
    let state = 'unknown';
    let title = '';
    for (const rawLine of text.replace(/\r/g, '').split('\n')) {
        const trimmed = rawLine.replace(/[\u00a0\u2007\u202f]/g, ' ').trim();
        if (!trimmed) continue;
        const marker = BULLET.exec(trimmed);
        const body = (marker ? trimmed.slice(marker[0].length) : trimmed).trim().replace(/^\*{1,2}|\*{1,2}$/g, '').trim();
        if (!body) continue;
        const kind = marker ? null : jobHeadingKind(body);
        if (kind) {
            state = kind;
            continue;
        }
        if (!title && !marker && lines.length === 0 && words(body) <= 12 && !/[.!?]$/.test(body)) {
            title = body.replace(/^(?:job title|position|role)\s*:\s*/i, '');
            continue;
        }
        if (state === 'skip') continue;
        lines.push({ text: body, bullet: Boolean(marker), level: lineLevel(body, state) });
    }
    return { lines, title };
}

function sentencesOf(text) {
    return words(text) > 30 ? text.split(/(?<=[.!?])\s+(?=[A-Z0-9])/).filter(Boolean) : [text];
}

const STOP = new Set(`a about above across after again against all also am an and any are as at be because been before being below between both but by can could did do does doing down during each either else etc few for from further had has have having he her here hers him his how i if in into is it its itself just let may me might more most must my no nor not now of off on once one only or other our ours out over own same she should so some such than that the their theirs them then there these they this those through to too under until up us very was we were what when where which while who whom why will with would you your yours able within including include includes using use used uses via per`.split(/\s+/));
const GENERIC = new Set(`experience experienced years year work working works worked team teams role roles job position company candidate candidates ability skills skill strong excellent good great knowledge understanding responsibilities responsibility requirements requirement qualifications qualification preferred required plus nice looking join opportunity opportunities environment employer equal degree bachelor bachelors master masters related field equivalent minimum benefits salary seeking successful ideal person people highly need needs make making take help helping support supporting provide providing ensure ensuring well best like relevant proven demonstrated effective effectively full part based building build builds built develop develops developing development want wants apply application applications deliver delivering ownership across familiarity familiar hands strongly passion passionate growing fast opportunity world great looking`.split(/\s+/));
const GENERIC_STEMS = new Set([...GENERIC].map(stem));

function extractTerms(lines, skillStems) {
    const counts = new Map();
    for (const line of lines) {
        const tokens = line.text.match(/[A-Za-z][A-Za-z0-9+#-]*/g) ?? [];
        const titleCase = tokens.length > 2 && tokens.filter(token => /^[A-Z]/.test(token)).length / tokens.length > 0.6;
        tokens.forEach((token, position) => {
            if (token.length < 4) return;
            const lower = token.toLowerCase();
            const key = stem(token);
            if (STOP.has(lower) || GENERIC.has(lower) || GENERIC_STEMS.has(key) || skillStems.has(key)) return;
            const nameLike = !titleCase && position > 0 && (/[a-z][A-Z]/.test(token) || /^[A-Z]{3,}$/.test(token));
            const entry = counts.get(key) ?? { count: 0, forms: new Map(), nameLike: false };
            entry.count += 1;
            entry.nameLike ||= nameLike;
            entry.forms.set(nameLike ? token : lower, (entry.forms.get(nameLike ? token : lower) ?? 0) + 1);
            counts.set(key, entry);
        });
    }
    return [...counts.entries()]
        .filter(([, entry]) => entry.count >= 2 || entry.nameLike)
        .sort((a, b) => b[1].count - a[1].count || Number(b[1].nameLike) - Number(a[1].nameLike))
        .slice(0, 12)
        .map(([key, entry]) => ({ key, term: [...entry.forms.entries()].sort((a, b) => b[1] - a[1])[0][0], count: entry.count }));
}

export function analyzeJob(text) {
    const { lines, title } = jobLines(text.trim());
    const texts = lines.map(line => line.text);
    const hits = scanSkills(texts);
    const skills = [];
    const skillStems = new Set();
    for (const [index, list] of hits) {
        const skill = SKILLS[index];
        let level = 'preferred';
        for (const hit of list) if (LEVEL_RANK[lines[hit.line].level] > LEVEL_RANK[level]) level = lines[hit.line].level;
        const first = list[0];
        skills.push({
            name: skill.name,
            category: skill.category,
            level,
            weight: SKILL_WEIGHT[level],
            count: list.length,
            surfaces: [...new Set(list.map(hit => hit.surface.toLowerCase()))],
            context: shorten(texts[first.line], 120, first.offset)
        });
        for (const word of `${skill.name} ${list.map(hit => hit.surface).join(' ')}`.match(/[A-Za-z]{3,}/g) ?? []) skillStems.add(stem(word));
    }
    skills.sort((a, b) => b.weight - a.weight || b.count - a.count || a.name.localeCompare(b.name));

    const candidates = lines.flatMap(line => sentencesOf(line.text).map(sentence => ({ text: sentence.trim(), level: line.level })))
        .filter(item => words(item.text) >= 4 && words(item.text) <= 60 && !BOILERPLATE.test(item.text));
    let requirements = candidates.map((item, order) => ({ ...item, order, weight: REQUIREMENT_WEIGHT[item.level] }));
    if (requirements.length > MAX_REQUIREMENTS) {
        requirements = [...requirements].sort((a, b) => LEVEL_RANK[b.level] - LEVEL_RANK[a.level] || a.order - b.order).slice(0, MAX_REQUIREMENTS).sort((a, b) => a.order - b.order);
    }
    return { title, words: words(text), skills, terms: extractTerms(lines, skillStems), requirements };
}

/* ---------- Keyword comparison ---------- */

export function compareKeywords(resume, job) {
    const skillTotal = job.skills.reduce((sum, skill) => sum + skill.weight, 0);
    const termShare = job.skills.length && job.terms.length ? 0.15 : job.terms.length ? 1 : 0;
    const skillShare = job.skills.length ? 1 - termShare : 0;
    const skillRows = job.skills.map((skill) => {
        const hit = resume.skills.get(skill.name);
        return {
            ...skill,
            found: Boolean(hit),
            resumeCount: hit?.count ?? 0,
            resumeSurfaces: hit?.surfaces ?? [],
            locations: hit?.locations.slice(0, 3) ?? [],
            evidence: hit ? hit.locations.some(location => EVIDENCE_SECTIONS.has(location.section)) : false,
            gain: skillTotal ? (100 * skillShare * skill.weight) / skillTotal : 0
        };
    });
    const termRows = job.terms.map(term => ({
        ...term,
        found: resume.stems.has(term.key),
        resumeCount: resume.stems.get(term.key) ?? 0,
        gain: (100 * termShare) / job.terms.length
    }));
    const skillScore = skillTotal ? (100 * skillRows.filter(row => row.found).reduce((sum, row) => sum + row.weight, 0)) / skillTotal : 0;
    const termScore = termRows.length ? (100 * termRows.filter(row => row.found).length) / termRows.length : 0;
    const available = skillRows.length > 0 || termRows.length > 0;
    return {
        available,
        score: available ? Math.round(skillShare * skillScore + termShare * termScore) : null,
        skillRows,
        termRows,
        matched: skillRows.filter(row => row.found).length,
        missing: skillRows.filter(row => !row.found).length,
        listedOnly: skillRows.filter(row => row.found && !row.evidence).length
    };
}

/* ---------- Semantic comparison ---------- */

export function dot(a, b) {
    let sum = 0;
    for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
    return sum;
}

export const mapSimilarity = similarity => Math.max(0, Math.min(1, (similarity - SIMILARITY.low) / (SIMILARITY.high - SIMILARITY.low)));
export const similarityLabel = similarity => (similarity >= SIMILARITY.strong ? 'Strong' : similarity >= SIMILARITY.partial ? 'Partial' : 'No clear match');

// Vectors must be normalized, so the dot product is the cosine similarity.
export function compareSemantic(requirements, units, requirementVectors, unitVectors) {
    const total = requirements.reduce((sum, item) => sum + item.weight, 0);
    const rows = requirements.map((requirement, index) => {
        let best = null;
        for (let j = 0; j < units.length; j++) {
            const similarity = dot(requirementVectors[index], unitVectors[j]);
            if (!best || similarity > best.similarity) best = { unit: units[j], similarity };
        }
        const similarity = best?.similarity ?? 0;
        const mapped = mapSimilarity(similarity);
        return { requirement: requirement.text, level: requirement.level, weight: requirement.weight, best, similarity, mapped, label: similarityLabel(similarity), gain: total ? (100 * requirement.weight * (1 - mapped)) / total : 0 };
    });
    const score = total ? Math.round((100 * rows.reduce((sum, row) => sum + row.weight * row.mapped, 0)) / total) : null;
    return { rows, score, strong: rows.filter(row => row.label === 'Strong').length, partial: rows.filter(row => row.label === 'Partial').length, none: rows.filter(row => row.label === 'No clear match').length };
}

/* ---------- Overall report ---------- */

const LABELS = { keywords: 'Keyword coverage', semantic: 'Meaning match', structure: 'Resume structure' };
const round1 = value => Math.round(value * 10) / 10;

export function buildReport({ resume, job = null, keywords = null, semantic = null }) {
    const scores = { keywords: keywords?.score ?? null, semantic: semantic?.score ?? null, structure: resume.score };
    const available = Object.keys(WEIGHTS).filter(key => scores[key] != null);
    const weightSum = available.reduce((sum, key) => sum + WEIGHTS[key], 0);
    const effective = Object.fromEntries(available.map(key => [key, (100 * WEIGHTS[key]) / weightSum]));
    const parts = Object.keys(WEIGHTS).map(key => ({
        key,
        label: LABELS[key],
        nominal: WEIGHTS[key],
        weight: effective[key] ?? 0,
        score: scores[key],
        points: scores[key] == null ? 0 : round1((scores[key] * effective[key]) / 100)
    }));
    const total = Math.round(parts.reduce((sum, part) => sum + part.points, 0));
    const renormalized = available.length < Object.keys(WEIGHTS).length;

    const fixes = [];
    const impact = (key, gain) => ((effective[key] ?? 0) * gain) / 100;

    if (keywords?.available) {
        const groups = { required: [], standard: [], preferred: [] };
        keywords.skillRows.filter(row => !row.found).forEach(row => groups[row.level].push(row));
        const names = { required: 'asked for as required', standard: 'mentioned in the posting', preferred: 'listed as nice to have' };
        for (const level of ['required', 'standard', 'preferred']) {
            const rows = groups[level];
            if (!rows.length) continue;
            fixes.push({
                kind: 'keywords',
                title: `Missing skills ${names[level]}: ${rows.slice(0, 6).map(row => row.name).join(', ')}${rows.length > 6 ? ` and ${rows.length - 6} more` : ''}`,
                detail: 'They do not appear anywhere in your resume. If you really have this experience, add it to a bullet or your skills list using the posting\'s wording. If you do not, leave it out.',
                impact: impact('keywords', rows.reduce((sum, row) => sum + row.gain, 0))
            });
        }
        const listed = keywords.skillRows.filter(row => row.found && !row.evidence && row.level !== 'preferred');
        if (listed.length) {
            fixes.push({
                kind: 'keywords',
                title: `Show, do not just list: ${listed.slice(0, 5).map(row => row.name).join(', ')}`,
                detail: 'These only appear in your skills list. Mention them in an experience bullet with what you built or achieved.',
                impact: 0.5 + listed.length * 0.2
            });
        }
        const missingTerms = keywords.termRows.filter(row => !row.found);
        if (missingTerms.length) {
            fixes.push({
                kind: 'keywords',
                title: `Posting wording missing from your resume: ${missingTerms.slice(0, 6).map(row => row.term).join(', ')}`,
                detail: 'These words are repeated in the job description. Use them where they honestly describe your work.',
                impact: impact('keywords', missingTerms.reduce((sum, row) => sum + row.gain, 0))
            });
        }
    }

    if (semantic?.rows) {
        semantic.rows
            .filter(row => row.mapped < 0.5)
            .sort((a, b) => b.gain - a.gain)
            .slice(0, 3)
            .forEach((row) => {
                fixes.push({
                    kind: 'semantic',
                    title: `No clear evidence for: “${shorten(row.requirement, 110)}”`,
                    detail: row.best ? `Closest line in your resume (${row.similarity.toFixed(2)}): “${shorten(row.best.unit.text, 110)}”. Add or rewrite a bullet that speaks to this directly, using only what you have actually done.` : 'Add a bullet that speaks to this directly, using only what you have actually done.',
                    impact: impact('semantic', row.gain)
                });
            });
    }

    for (const item of resume.checks) {
        if (item.status === 'pass' || !item.fix) continue;
        fixes.push({ kind: 'structure', title: item.fix, detail: item.detail, impact: impact('structure', item.max - item.points) });
    }

    fixes.sort((a, b) => b.impact - a.impact);
    return {
        total,
        parts,
        renormalized,
        fixes: fixes.filter(fix => fix.impact >= 0.3).slice(0, 10).map(fix => ({ ...fix, impact: round1(fix.impact) })),
        jobTitle: job?.title ?? ''
    };
}

/* ---------- Samples ---------- */

export const SAMPLES = {
    resume: `Priya Nair
Backend Software Engineer
priya.nair@example.com | +91 98765 43210 | Bengaluru, India
linkedin.com/in/priya-nair-example | github.com/priyanair-example

SUMMARY
Backend software engineer with 5 years of experience building Python services and data pipelines on AWS. Comfortable owning features end to end, from design to production support.

SKILLS
Languages: Python, SQL, JavaScript, Bash
Frameworks: Django, FastAPI, Flask
Cloud and DevOps: AWS (EC2, S3, Lambda), Docker, Terraform, GitHub Actions, Linux
Data: PostgreSQL, Redis, Airflow, Pandas
Practices: REST APIs, microservices, unit testing (pytest), code review, Agile and Scrum

EXPERIENCE
Senior Software Engineer, BrightCart Technologies, Bengaluru
Mar 2022 – Present
• Designed and built 12 REST microservices in Python (FastAPI) handling 2.5M requests per day with 99.95% uptime.
• Reduced p95 API latency by 38% by adding Redis caching and rewriting slow PostgreSQL queries.
• Containerised services with Docker and automated deployments to AWS using Terraform and GitHub Actions, cutting release time from 2 hours to 15 minutes.
• Led a team of 4 engineers through a migration from a monolith to microservices, delivered 2 weeks ahead of schedule.
• Mentored 3 junior developers through weekly code reviews and pairing sessions.
• Responsible for on-call support and incident response for the payments platform.

Software Engineer, Nimbus Analytics, Pune
Jul 2019 – Feb 2022
• Built Airflow pipelines that processed 400 GB of daily event data into PostgreSQL for analytics dashboards.
• Developed Django REST APIs used by 3 internal teams, with 92% unit test coverage using pytest.
• Worked on improving the build pipeline for the team.
• Collaborated with product managers and designers in Agile sprints to deliver 15 customer-facing features.

EDUCATION
B.Tech in Computer Science, Visvesvaraya Technological University, 2015 – 2019

CERTIFICATIONS
AWS Certified Developer – Associate, 2021`,
    jobMatch: `Senior Backend Engineer

About us
BrightWave builds logistics software used by 500 retailers. We are a friendly, fast-growing team.

Responsibilities
- Design, build and maintain scalable REST APIs and microservices in Python.
- Own the deployment pipeline: containerise services with Docker and automate releases with CI/CD.
- Improve the performance and reliability of our PostgreSQL-backed services.
- Mentor junior engineers and review code.
- Work with product managers in an Agile team to deliver new features.

Requirements
- 4+ years of professional experience with Python and a web framework such as Django or FastAPI.
- Strong knowledge of SQL and relational databases.
- Hands-on experience with AWS (EC2, S3, Lambda) and infrastructure as code (Terraform).
- Experience running Kubernetes in production.
- Good communication skills and a collaborative attitude.

Nice to have
- Experience with Kafka or other message queues.
- Familiarity with Airflow or data pipelines.
- Knowledge of Go.

Benefits
- Health insurance, remote-friendly, 25 days of paid leave.`,
    jobOther: `Digital Marketing Manager

About us
Bloom & Co is a lifestyle brand selling sustainable home products online.

Responsibilities
- Plan and run multi-channel marketing campaigns across social media, email and paid search.
- Own our content strategy and work with designers and copywriters to publish weekly.
- Manage the monthly marketing budget and report on return on ad spend.
- Grow organic traffic through SEO and track performance in Google Analytics.
- Run A/B tests on landing pages and email subject lines.

Requirements
- 5+ years of experience in digital marketing, ideally in e-commerce.
- Proven track record of managing paid campaigns on Google Ads and Meta.
- Strong copywriting and brand storytelling skills.
- Experience with HubSpot or a similar CRM and email marketing platform.
- Excellent communication and stakeholder management skills.

Nice to have
- Experience with influencer partnerships.
- Familiarity with Shopify.

Benefits
- Flexible hours, annual learning budget, 24 days of paid leave.`
};
