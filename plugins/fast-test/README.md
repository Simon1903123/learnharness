# Fast test

A LearnHarness Core plugin (Simone's fork) for a **30-question multiple-choice test**.

- Pick **Fast Test** on the home screen and say what the test covers (attach your summaries if you like).
- The practice agent writes all 30 closed questions at once: four options (A–D), exactly one right.
- Move through the questions with **Back** / **Next** (Enter also goes to the next one). Nothing is graded while you work.
- **Finish** ends the test. If some questions have no answer, you are asked to confirm; unanswered questions count as wrong.
- The score is computed by the plugin, not by the model: correct ÷ 30 × 100, rounded, never below 1.
- The results list every question with your answer and the right one. A one-line explanation appears under each question you missed.

The plugin is enabled by default. It can be turned off in **Settings → Core plugins**.

The answer key travels with the questions, so the expandable tool call in the transcript shows it, like every committed practice solution.
