'use strict';

importScripts('preferences.js', 'button.js', 'background.js', 'guide-background.js');

// Executed in Maxroll's main world on demand. Return only the requested public
// planner, never the entire page state. No extension APIs run in this function.
function currentMaxrollProfile(page) {
	if (location.href !== page) return null;
	const routes = window.__remixContext?.state?.loaderData;
	const slug = location.pathname.split('/').filter(Boolean).at(-1);
	const planner = routes?.['poe2-planner-by-id']?.profile;
	if (planner?.id === slug) return planner;
	const post = routes?.['branch-posts']?.post;
	if (post?.slug !== slug) return null;
	const profiles = post.gutenbergBlock?.map(block => block.plannerProfile).filter(Boolean) || [];
	const selected = document.querySelector('[data-poe2-profile]')?.dataset.poe2Profile;
	return profiles.find(profile => profile.id === selected) || profiles[0] || null;
}

browser.runtime.onMessage.addListener((message, sender, respond) => {
	if (message?.type !== 'maxroll-profile' || sender.frameId !== 0 || !sender.tab ||
		sender.url !== message.page || !buildPage(sender.url) ||
		!/^https:\/\/maxroll\.gg\/poe2\/(?:planner|build-guides)\//.test(sender.url)) return;
	browser.scripting.executeScript({
		target: { tabId: sender.tab.id }, world: 'MAIN', func: currentMaxrollProfile, args: [sender.url]
	}).then(([frame]) => respond(frame?.result ?? null), () => respond(null));
	return true;
});
