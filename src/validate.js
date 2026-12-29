'use strict';

// Shared by the injected reader and the background link resolver.
function looksLikeCode(value) {
	return /^e[\w+\/-]{40,}={0,2}$/.test(value);
}

async function validateBuildCode(value) {
	if (!value || value.length > 4000000 || !looksLikeCode(value)) throw Error('No supported Path of Building export was found.');
	// Read through the deflate checksum. A truncated stream can still yield
	// the entire opening tag, even when the eventual import would fail.
	let reader, size = 0, xml = '';
	const decoder = new TextDecoder();
	try {
		const bytes = Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
		reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
		while (true) {
			const { value: chunk, done } = await reader.read();
			if (done) break;
			size += chunk.byteLength;
			if (size > 8000000) {
				await reader.cancel();
				break;
			}
			xml += decoder.decode(chunk, { stream: true });
		}
		xml += decoder.decode();
	} catch {
		throw Error('The PoB code is incomplete or damaged.');
	}
	if (size > 8000000) throw Error('The PoB export is too large.');
	const root = /^\s*(?:<\?xml[^>]*>\s*)?<(PathOfBuilding2?)(?:\s|>)/.exec(xml);
	if (!root) throw Error('This export does not contain a Path of Building build.');
	if (!xml.trimEnd().endsWith('</' + root[1] + '>')) throw Error('The PoB code is incomplete or damaged.');
	return value;
}
