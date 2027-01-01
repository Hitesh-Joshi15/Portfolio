# Interactive Portfolio Website

## Overview

This portfolio is a no-build HTML, CSS, and JavaScript application with two distinct presentations:

- Professional view: a structured light product-style portfolio for recruiters and hiring managers.
- Creative view: the original effects-rich experience with Three.js, interactive text, sound, a spiral timeline, and games.

The same canonical page and public facts support both views. The separate 3D room remains an independent experience.

## Goals

- Present AI, backend, product-maintenance, and interface work clearly.
- Keep the Creative experience available without loading its expensive dependencies on a cold Professional visit.
- Preserve truthful project evidence and omit unavailable project-specific source links.
- Provide a real contact transport rather than simulated success.
- Keep games and the footer character optional and accessible.

## Architecture

- `portfolio-mode.js` selects the view before body rendering and owns optional dependency groups.
- Professional presenters reuse existing project and content nodes instead of maintaining a second page.
- `experience-data.js` supplies the same records to the Professional career view and Creative spiral timeline.
- `skills-data.js` supplies the toolkit and Creative visualizations.
- Three.js, Chart.js, Firebase, games, and character dependencies load only when required.
- Netlify Forms handles the contact form on the canonical deployment; mirrors use a native POST fallback.

## Professional Experience

The Professional view uses a white, blue, lavender, and mint Aurora surface, restrained glass panels, responsive bento layouts, accessible filters, project previews, and reduced-motion fallbacks. It includes factual portfolio metrics derived from the rendered content rather than fabricated live statistics.

## Creative Experience

The Creative view preserves the original dark layout and effects. A single view switch restores its original section order, typography, navigation, canvases, games entry, and interactions. The one-click loader can be skipped, including when clicked before its lazy script finishes loading.

## Project Preview Design

External previews load only after explicit visitor action. The local project cover remains visible while loading, requests can be cancelled, and a five-second fallback returns control if the site is slow or blocked. ParkSpot is a fixed-width legacy site, so it is rendered in a scaled desktop viewport inside a split preview layout.

## Accessibility and Reliability

- Native buttons, form labels, disclosures, and dialog semantics.
- Keyboard navigation, Escape handling, focus restoration, and focus-visible styles.
- Reduced-motion, touch, forced-colors, and browser recoloring handling.
- Optional effects pause when hidden or ineligible.
- Automated coverage for responsive layouts, contact states, previews, mode changes, games, the character, and the 3D room.

## Verification

The current local suite contains 52 Playwright browser scenarios and six mode-controller tests. Tests mock contact acceptance and leaderboard reads; they do not send real messages or write production scores.

## Current Limitations

- Most project covers are explicitly labeled illustrations rather than application screenshots.
- Some project-specific source repositories are not published in the portfolio.
- External sites can reject iframe embedding or require authentication.
- Netlify form detection, notification configuration, deployment, and an approved inbox test are still external release steps.

## Next Evidence to Add

- Real screenshots and short recordings for each project.
- Architecture diagrams and verified technical tradeoffs.
- Measured outcomes with clear provenance.
- A model card and evaluation dashboard for the planned two-mode portfolio chatbot.
