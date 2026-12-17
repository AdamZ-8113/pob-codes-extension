const row = (v) => v && typeof v === "object" && !Array.isArray(v) ? v : {};
const list = (v) => Array.isArray(v) ? v : [];
const text = (v) => typeof v === "string" ? v : "";
const heading = (key) => key === "faqs" ? "FAQs" :
	key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, c => c.toUpperCase());
function richText(value, depth = 0) {
	if (depth > 40)
		return "";
	const node = row(value);
	const children = list(node.children);
	if (node.type === "linebreak")
		return "\n";
	if (node.type === "page-break")
		return "\n\n";
	if (node.type === "rotation") {
		const data = row(node.data);
		return ["opener", "loop"].map(key => {
			const names = list(data[key]).map(step => text(row(row(step).entity).name)).filter(Boolean);
			return names.length ? (key === "loop" ? "Repeat " : "") + names.join(" -> ") : "";
		}).filter(Boolean).join("\n") + "\n";
	}
	if (typeof node.text === "string")
		return node.text;
	const parts = children.map(child => richText(child, depth + 1));
	if (node.type === "list") {
		const numbered = node.listType === "number" || node.tag === "ol";
		return "\n" + parts.map((part, i) => {
			const bullet = numbered ? (Number(node.start) || 1) + i + ". " : "- ";
			return part.trim() ? (part.startsWith("\n") ? "" : bullet) + part.trim() : "";
		}).filter(Boolean).join("\n") + "\n";
	}
	const content = parts.join("");
	if (node.type === "link" && /^https?:\/\//i.test(text(node.url)) && content !== node.url) {
		return content + " (" + node.url + ")";
	}
	if (node.type === "pros-cons-column")
		return (node.prosConsType === "pros" ? "Pros" : "Cons") + content;
	if (node.type === "heading" || node.type === "rotation-title" || node.type === "disclaimer-title") {
		return "\n" + content + "\n";
	}
	return node.type === "paragraph" ? content + "\n" : content;
}
function documentText(value) {
	const content = typeof value === "string" ? value : richText(row(value).root);
	return content.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
function maxrollNotes(data, profiles) {
	const sections = [];
	function add(title, value) {
		const body = documentText(value);
		if (body)
			sections.push(title + "\n" + body);
	}
	for (const [key, doc] of Object.entries(row(data.globalNotes)))
		add(heading(key), doc);
	for (const profile of profiles) {
		const name = text(profile.name) || "Build";
		for (const [key, doc] of Object.entries(row(profile.widgetNotes)))
			add(name + " - " + heading(key), doc);
		for (const group of ["equipment", "skills", "passives", "atlas", "genesis"]) {
			const source = row(profile[group]);
			for (const entry of list(source.variants ?? source.steps).map(row)) {
				const section = name + " - " + (text(entry.name) || heading(group));
				add(section, entry.notes);
				for (const [slot, metadata] of Object.entries(row(entry.slotMetadata))) {
					add(section + " - " + heading(slot), row(metadata).notes);
				}
			}
		}
	}
	for (const [key, entries] of Object.entries(row(data.noteLists))) {
		for (const entry of list(entries).map(row)) {
			add([heading(key), text(entry.title)].filter(Boolean).join(" - "), entry.text);
		}
	}
	const notes = sections.join("\n\n");
	if (!notes)
		return;
	// Leave room for gear, trees and gems under the build-code size limit.
	const bytes = new TextEncoder().encode(notes);
	if (bytes.length <= 96 * 1024)
		return notes;
	const prefix = new TextDecoder().decode(bytes.subarray(0, 96 * 1024), { stream: true });
	return prefix.trimEnd() + "\n\nNotes shortened. See the original guide for the rest.";
}
