dofile("HeadlessWrapper.lua")
newBuild()
local tree = build.spec.tree
local db = { version = latestTreeVersion, acts = build.acts, classes = {}, links = {}, attrs = {}, gems = {}, bases = {}, uniques = {}, runes = {}, quests = {} }
for id, class in pairs(tree.classes) do
	local asc = {}
	for index, a in pairs(class.classes) do
		if index > 0 then asc[a.name] = { index, a.startNodeId, a.internalId } end
	end
	db.classes[class.name] = { id = id, internal = class.integerId, start = class.startNodeId, asc = asc }
end
for id, node in pairs(tree.nodes) do
	db.links[tostring(id)] = node.linkedId or {}
	if node.isAttribute then table.insert(db.attrs, id) end
end
table.sort(db.attrs)
for _, gem in pairsSortByKey(data.gems) do
	if gem.name and not gem.isLegacy and gem.grantedEffect then
		local limits = {}
		for i = 1, gem.naturalMaxLevel or 1 do
			local level = gem.grantedEffect.levels[i]
			limits[i] = level and level.levelRequirement or 1000
		end
		db.gems[gem.name] = { gem.gameId, gem.variantId, gem.grantedEffectId, limits }
	end
end
for name, bases in pairs(data.itemBasesByName) do
	local base = bases[1]
	local broad, specific = new("Item").GetSocketedAugmentTypes({ base = base })
	db.bases[name] = { base.implicit or "", broad or "", specific }
end
for _, item in pairsSortByKey(main.uniqueDB.list) do
	if item.title and item.base then db.uniques[item.title] = item:BuildRaw() end
end
for name, rune in pairs(data.itemMods.Runes) do
	local mods = {}
	for slot, mod in pairs(rune) do
		if type(mod) == "table" and mod[1] then
			local lines = {}
			for _, line in ipairs(mod) do table.insert(lines, line) end
			for _, line in ipairs(mod.bonded or {}) do table.insert(lines, "Bonded: " .. line) end
			mods[slot] = lines
		end
	end
	db.runes[name] = mods
end
for _, q in ipairs(data.questRewards) do
	if q.useConfig ~= false then
		table.insert(db.quests, { q.Act, "quest" .. q.Description .. q.Area .. q.Info, q.Area, q.Options })
	end
end
print("LOOKUPS=" .. require("dkjson").encode(db))
