# Portfolio Chatbot Data

This folder is the provider-neutral, public-safe knowledge source for two future chatbot modes:

- Basic mode: a locally trained intent classifier selects approved answers and records.
- Connected mode: a hosted LLM receives only relevant approved public context.

The chatbot is not implemented yet. These files are an editable starting point.

## Formats

- JSON: public facts and approved answers loaded by the website or backend.
- JSONL: one training or evaluation example per line.
- Markdown: longer case studies that benefit from headings and prose.
- YAML: reserve for future deployment/provider configuration; do not use it as runtime knowledge in this no-build site.

## Folder Map

- `manifest.json`: dataset version, file inventory, and mode inputs.
- `profile.json`: identity, current role, public contact, and public links.
- `experience.json`: employment and internship records.
- `education.json`: education records.
- `projects.json`: featured project facts and evidence status.
- `skills.json`: current, occasional, exploring, and past skills.
- `credentials.json`: recognitions and course/certificate records.
- `faq.json`: approved concise answers for Basic mode.
- `guardrails.json`: identity, confidentiality, unknown-answer, and provider rules.
- `case-studies/`: long-form public project evidence.
- `training/intents.jsonl`: paraphrased questions for model training.
- `evaluation/questions.jsonl`: held-out questions that must never be copied into training.
- `validate.mjs`: syntax, ID, reference, and expected-count validation.

## Adding or Updating Knowledge

1. Choose the file that owns the fact. Do not repeat the same fact in multiple knowledge files unless an FAQ answer references it.
2. Give every new record a stable lowercase ID such as `project.my-new-project`.
3. Add only information you are comfortable publishing in the GitHub repository and sending to a configured LLM provider.
4. Add `sourceRefs` to FAQ answers so each response can be traced to approved records.
5. Update `lastVerified` and `datasetVersion` when facts change.
6. Run the validator before committing:

```powershell
npm run test:chatbot-data
```

## Adding a Project

Add a record to `projects.json` with:

```json
{
  "id": "project.example",
  "title": "Example Project",
  "category": "ai",
  "kind": "Machine learning application",
  "description": "A factual public description.",
  "tags": ["Python"],
  "liveUrl": null,
  "sourceUrl": null,
  "sourceStatus": "project_specific_source_not_published",
  "media": {
    "type": "illustration",
    "description": "Describe what the media proves."
  }
}
```

Do not use the general GitHub profile as if it were a project-specific repository.

## Adding Training Examples

Add one valid JSON object per line to `training/intents.jsonl`:

```json
{"id":"train.example.001","text":"A natural visitor question","intent":"example_intent","targetRefs":["faq.example"],"paraphraseGroup":"example-a"}
```

Guidelines:

- Write natural variations, including short questions and recruiter-style wording.
- Keep closely related paraphrases in the same `paraphraseGroup` when creating train/test splits.
- Do not train on the exact evaluation questions.
- Include unknown, ambiguous, and prohibited examples when the training pipeline supports rejection classes.
- Do not generate hundreds of near-duplicate questions; diversity matters more than volume.

## Adding Evaluation Questions

Add one object per line to `evaluation/questions.jsonl`:

```json
{"id":"eval.example.001","question":"An unseen question","expectedIntent":"example_intent","expectedRefs":["faq.example"],"expectedBehavior":"answer"}
```

Keep evaluation data held out. Measure at least:

- Intent accuracy and macro F1.
- Unknown/out-of-scope rejection.
- Sensitive-question refusal.
- Source/reference correctness.
- False confident answer rate.
- Browser model size, load time, memory, and response latency.

## Public-Safety Checklist

Never add:

- Patient or protected health information.
- Customer, hospital, or production-system identities.
- Employer source code, tickets, credentials, secrets, internal URLs, or roadmaps.
- API keys or provider tokens.
- Private salary, notice-period, immigration, or availability details unless intentionally published.
- Claims that Hitesh created or owns the established PFM product.

Before publishing a new fact, ask: "Would I be comfortable showing this exact record in the public GitHub repository?"
