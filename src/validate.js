'use strict';

// Shared by the injected reader and the background link resolver.
function looksLikeCode(value) {
	return /^e[\w+\/-]{40,}={0,2}$/.test(value);
}

// Check the same native query before fetching it and before passing it to PoB.
// Keep the original encoded text for the request and the desktop link.
function ninjaExportParams(game, query) {
	if (query.length > 2048) return;
	const params = new URLSearchParams(query);
	if (!params.get('overview') || !params.get('account') || !params.get('name')) return;
	// Firefox's isolated world cannot iterate URLSearchParams.keys().
	for (const part of query.split('&')) {
		const match = /^(overview|account|name|snapshot|type|timeMachine)=[\w.%+~-]+$/.exec(part);
		if (!match || params.getAll(match[1]).length !== 1) return;
	}
	if (game !== 'poe1' && params.has('type')) return;
	if (params.has('timeMachine') && params.has('snapshot')) return;
	return params;
}

async function validateBuildCode(value) {
	if (typeof value !== 'string' || !value || value.length > 4000000) throw Error('No supported Path of Building export was found.');
	// Some guides repeat the full code back to back. Only collapse identical
	// copies, then validate the entire remaining stream, including its checksum.
	const half = value.length / 2;
	if (Number.isInteger(half) && value.slice(0, half) === value.slice(half)) value = value.slice(0, half);
	if (!looksLikeCode(value)) throw Error('No supported Path of Building export was found.');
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
	return { payload: value, game: root[1] === 'PathOfBuilding2' ? 'poe2' : 'poe1' };
}
