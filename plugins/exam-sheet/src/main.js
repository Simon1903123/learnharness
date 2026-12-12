/**
 * Exam sheet (Simone's fork) — frontend. The editor shows the whole mock
 * exam: closed questions as checkbox lists (never saying how many are
 * right), open questions as text fields. The learner answers in any order
 * and submits once. The submitted card shows each closed answer marked
 * right/wrong against the key and each open answer as written.
 *
 * Plain ES module built only on the host's controlled ctx.ui widgets.
 */

const TYPE_ID = "exam-sheet";
const RIGHT = "var(--lh-success)";
const WRONG = "var(--lh-error)";
const NEUTRAL = "var(--lh-warning)";

function el(tag, className, text) {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (text !== undefined) node.textContent = text;
	return node;
}

function itemsOf(input) {
	const payload = input && input.payload;
	return payload && Array.isArray(payload.items) ? payload.items : [];
}

/** The controlled draft: one entry per item, in sheet order. */
function emptyDraft(items) {
	const draft = new Map();
	for (const item of items) draft.set(item.id, item.kind === "closed" ? { selected: [] } : { text: "" });
	return draft;
}

function draftFromSubmission(items, submission) {
	const draft = emptyDraft(items);
	if (!submission || submission.status === "empty") return draft;
	const answers = submission.value && Array.isArray(submission.value.answers) ? submission.value.answers : [];
	for (const answer of answers) {
		if (!draft.has(answer.id)) continue;
		const item = items.find((i) => i.id === answer.id);
		if (item.kind === "closed") draft.set(answer.id, { selected: Array.isArray(answer.selected) ? [...answer.selected] : [] });
		else draft.set(answer.id, { text: typeof answer.text === "string" ? answer.text : "" });
	}
	return draft;
}

function submissionOf(items, draft) {
	return {
		answers: items.map((item) => {
			const value = draft.get(item.id);
			return item.kind === "closed"
				? { id: item.id, selected: keysInOrder(value.selected, item) }
				: { id: item.id, text: value.text };
		}),
	};
}

/** Keep selected keys in option order, so the saved value is stable. */
function keysInOrder(selected, item) {
	const order = item.options.map((o) => o.key);
	return order.filter((k) => selected.includes(k));
}

function answeredCount(items, draft) {
	let n = 0;
	for (const item of items) {
		const value = draft.get(item.id);
		if (item.kind === "closed" ? value.selected.length > 0 : /\S/.test(value.text)) n += 1;
	}
	return n;
}

function header(number, total, item) {
	const row = el("div", "lh-exam-sheet__header");
	row.append(
		el("span", "lh-exam-sheet__number", `Question ${number}/${total}`),
		el("span", "lh-exam-sheet__kind", item.kind === "closed" ? "Closed" : "Open"),
	);
	return row;
}

function optionsFor(item) {
	return item.options.map((option) => ({ key: option.key, letter: option.key, label: option.text, markdown: option.text }));
}

export function activate(ctx) {
	const unregister = ctx.registerProblemRenderer({
		id: TYPE_ID,
		supportedContractVersions: [1],

		mountSubmissionEditor(container, context) {
			const items = itemsOf(context.input);
			const signal = context.signal;
			const opts = { signal };
			let active = context.active;
			let draft = draftFromSubmission(items, context.submission);
			const root = el("div", "lh-exam-sheet");
			container.append(root);

			const summary = el("div", "lh-exam-sheet__summary");
			const summaryBadge = el("span");
			summary.append(summaryBadge, el("span", "lh-exam-sheet__hint", "Enter adds a new line · submit with the Submit button or Ctrl/Cmd+Enter"));
			root.append(summary);
			const badge = ctx.ui.mountBadge(summaryBadge, { text: "" }, opts);

			const widgets = []; // { id, kind, handle, box }
			const publish = () => {
				if (signal.aborted) return;
				const answered = answeredCount(items, draft);
				badge.update({
					text: `Answered ${answered}/${items.length}`,
					...(answered === items.length ? { color: RIGHT } : {}),
				});
				context.onChange({ status: "ready", value: submissionOf(items, draft) });
			};

			items.forEach((item, index) => {
				const box = el("section", "lh-exam-sheet__item");
				box.dataset.examItem = item.id;
				box.append(header(index + 1, items.length, item));
				const prompt = el("div", "lh-exam-sheet__prompt");
				box.append(prompt);
				ctx.ui.mountMarkdown(prompt, { text: item.prompt }, opts);
				const field = el("div", "lh-exam-sheet__field");
				box.append(field);
				root.append(box);
				if (item.kind === "closed") {
					const handle = ctx.ui.mountOptionList(field, {
						label: `Question ${index + 1} options`,
						mode: "multiple",
						options: optionsFor(item),
						selected: draft.get(item.id).selected,
						disabled: !active,
						onChange(keys) {
							if (!active || signal.aborted) return;
							draft.set(item.id, { selected: [...keys] });
							handle.update({ selected: [...keys] });
							publish();
						},
					}, opts);
					widgets.push({ id: item.id, kind: "closed", handle, box });
				} else {
					const handle = ctx.ui.mountTextarea(field, {
						label: `Your answer to question ${index + 1}`,
						value: draft.get(item.id).text,
						placeholder: "Write your answer…",
						rows: 5,
						disabled: !active,
						onChange(value) {
							if (!active || signal.aborted) return;
							draft.set(item.id, { text: value });
							handle.update({ value });
							publish();
						},
					}, opts);
					widgets.push({ id: item.id, kind: "open", handle, box });
				}
			});
			publish();

			const focusedIndex = () => {
				const activeElement = document.activeElement;
				return widgets.findIndex((w) => activeElement && w.box.contains(activeElement));
			};

			return {
				update(props) {
					active = props.active;
					if (props.submission && props.submission.status !== "empty") {
						draft = draftFromSubmission(items, props.submission);
					}
					for (const w of widgets) {
						const value = draft.get(w.id);
						if (w.kind === "closed") w.handle.update({ selected: value.selected, disabled: !active });
						else w.handle.update({ value: value.text, disabled: !active });
					}
				},
				focus() {
					const first = widgets.find((w) => w.kind === "closed" ? draft.get(w.id).selected.length === 0 : !/\S/.test(draft.get(w.id).text)) ?? widgets[0];
					first?.handle.focus();
				},
				handleKeyDown(key) {
					const index = focusedIndex();
					if (key === "Enter") {
						// Never submit the whole exam by accident: plain Enter is a new
						// line in an open answer and does nothing elsewhere.
						const w = widgets[index];
						const target = document.activeElement;
						if (w && w.kind === "open" && target && target.tagName === "TEXTAREA" && active) {
							const value = draft.get(w.id).text;
							const start = target.selectionStart ?? value.length;
							const end = target.selectionEnd ?? value.length;
							const next = value.slice(0, start) + "\n" + value.slice(end);
							draft.set(w.id, { text: next });
							w.handle.update({ value: next });
							publish();
							requestAnimationFrame(() => {
								try { target.setSelectionRange(start + 1, start + 1); } catch { /* detached */ }
							});
						}
						return "handled";
					}
					if (key === "Tab" && index >= 0 && index < widgets.length - 1) {
						widgets[index + 1].handle.focus();
						widgets[index + 1].box.scrollIntoView({ block: "nearest" });
						return "handled";
					}
					return "pass";
				},
				dispose() {
					root.remove();
				},
			};
		},

		mountSubmitted(container, context) {
			if (context.signal.aborted) return;
			const items = itemsOf(context.input);
			const opts = { signal: context.signal };
			const result = context.processing && "result" in context.processing ? context.processing.result : null;
			const graded = new Map((result && Array.isArray(result.items) ? result.items : []).map((i) => [i.id, i]));
			const answers = new Map(
				(context.submission && Array.isArray(context.submission.answers) ? context.submission.answers : []).map((a) => [a.id, a]),
			);
			const root = el("div", "lh-exam-sheet lh-exam-sheet--submitted");
			container.append(root);

			if (result && result.closed && result.closed.count > 0) {
				const slot = context.headerContainer ?? root;
				const holder = el("span");
				slot.append(holder);
				const percent = result.closed.percent ?? 0;
				ctx.ui.mountBadge(holder, {
					text: `Closed ${result.closed.exact}/${result.closed.count} right`,
					color: percent >= 60 ? RIGHT : percent >= 40 ? NEUTRAL : WRONG,
				}, opts);
			}
			if (context.processing && "error" in context.processing) {
				root.append(el("p", "lh-exam-sheet__error", `Automatic grading failed: ${context.processing.error}`));
			}

			items.forEach((item, index) => {
				const box = el("section", "lh-exam-sheet__item");
				box.append(header(index + 1, items.length, item));
				const prompt = el("div", "lh-exam-sheet__prompt");
				box.append(prompt);
				ctx.ui.mountMarkdown(prompt, { text: item.prompt }, opts);
				const answer = answers.get(item.id);
				if (item.kind === "closed") {
					const selected = answer && Array.isArray(answer.selected) ? answer.selected : [];
					const field = el("div", "lh-exam-sheet__field");
					box.append(field);
					ctx.ui.mountAnsweredOptions(field, {
						label: `Question ${index + 1} answer`,
						options: item.options.map((o) => ({
							key: o.key, letter: o.key, label: o.text, markdown: o.text,
							selected: selected.includes(o.key),
							correct: item.correct.includes(o.key),
						})),
					}, opts);
					const g = graded.get(item.id);
					const mark = el("span");
					box.querySelector(".lh-exam-sheet__header").append(mark);
					if (g) {
						ctx.ui.mountBadge(mark, {
							text: g.exact ? "right" : selected.length === 0 ? "not answered" : `wrong · partial ${g.partial}%`,
							color: g.exact ? RIGHT : WRONG,
						}, opts);
					}
				} else {
					const text = answer && typeof answer.text === "string" ? answer.text : "";
					const written = el("div", "lh-exam-sheet__written", /\S/.test(text) ? text : "(not answered)");
					box.append(written);
				}
				root.append(box);
			});
			return () => root.remove();
		},
	});
	return () => unregister();
}
