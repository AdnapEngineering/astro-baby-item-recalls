# The plan for Baby Item Recalls

[Baby Item Recalls](https://adnapengineering.github.io/astro-baby-item-recalls/) lets parents check whether something they own for a child has been recalled. This page covers the main decisions I made, what they cost, what went wrong and what's next. The [README](README.md) covers how it works and how to run it, and [docs](docs/) has the details.

I started it in July 2025 but didn't make much progress until 2026. I made most of the decisions, and used AI to help write the code and tests.

## Why it exists

The Consumer Product Safety Commission (CPSC) publishes every product recall, but its data has no usable category for children's products. A parent checking a crib has to dig through space heaters and power tools. Car seats aren't there at all, because a different agency, NHTSA, handles them.

This site puts both in one place, for children's products only. It has 1,052 recalls as of December 2026 and updates every day.

## How it got here

| When            | What changed                                                                                      |
| --------------- | ------------------------------------------------------------------------------------------------- |
| Jul to Aug 2025 | One page that asked CPSC for recent recalls                                                       |
| May to Jul 2026 | A children's filter that worked, and checks on the data CPSC sends                                |
| Aug 2026        | A database, scheduled updates and pages by hazard                                                 |
| Oct 2026        | A page for each recall, search, daily updates, and tests that run before every release            |
| Nov 2026        | Browsing by product type, more photos and faster pages                                            |
| Dec 2026        | Car seats, recalls back to 2018, a dark theme, and My gear, which checks a list of things you own |

## Main decisions

### Build the site once a day instead of calling CPSC live

The first version called CPSC from each visitor's browser. Nothing was saved, so a recall had no page to link to, and when CPSC was down, so was the list.

Now a job runs once a day, saves the recalls to a database and rebuilds the site as plain files on GitHub Pages. Visitors never wait on CPSC, and if an update fails, the site keeps what it had. The downside is that a new recall can take a day to show up, and even a small data fix needs a rebuild. ([#1], [#3])

### Astro and Turso

I picked Astro because recalls are published once, rarely change and look the same to everyone. Most pages are text and photos, so they don't need much JavaScript. Only search and My gear use React. Next.js can export a static site too, but it sends React with every page. Eleventy and Hugo are just as light, but adding a typed React search would have taken more work.

I picked Turso because the daily job and the build each start on an empty machine, so they need somewhere shared to keep the data. It's hosted SQLite, so there's no server to look after, and tests can run on a throwaway local file. Postgres would work, but I'd use very little of it. Cloudflare D1 is the closest match, but it makes the most sense for a site hosted on Cloudflare.

Turso is more than I need right now. With about 1,000 recalls and one update a day, a SQLite file in the repo could do the job. I'd still pick Turso, because it saves committing data every day and leaves room for features that need live data.

### Start at 2018

I started CPSC recalls at 2018 because I assume children's products last about 7 to 10 years, since most get reused at least once. I also wanted to keep the data small, so search stays quick and the results stay relevant. Older hand-me-downs aren't covered, so the site says how far back it goes. ([#58], [#59])

Car seats start at 2021. They expire 6 to 10 years after they're made. ([#32])

### Use rules to pick the recalls, and AI to check the rules

CPSC leaves its category fields empty, so the site has to work out which products are for children. The notices make that hard, because nearly every hazard paragraph mentions children, even for lighters and power tools.

I went with plain rules based on product types, children's brands and safety laws that only cover children's products. They're free, they give the same answer every time, and I can test them. They also took a few rounds to get right:

- Matching the word "children" in hazard text let in lighters and trade tools. Fixing that and a few loose product words removed 65 of 356 recalls. ([#34])
- A check against three years of CPSC data found 16 recalls that belonged on the site but weren't there. ([#35])
- "Described" contains "crib", which let in scuba regulators and speakers. ([#61])

Some notices never say who the product is for, and no rule can fix that. For those, I had an AI model (Claude Haiku 5.5) read all 2,892 CPSC recalls since 2018 and compared its answers with the rules. It was right to disagree on 71 of them, and each one is now settled by its recall number, with a reason. ([#63])

New recalls can still be misjudged, so each update lists the rejected ones whose hazard mentions children.

### Don't trust the data

CPSC's data can look fine when it isn't, so the site handles the problems I've run into so far:

| What CPSC does                                                  | What the site does                                                                   |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Says "200 OK" but sends one fake recall when its database fails | Treats it as an outage, retries, and saves nothing unless every request works ([#4]) |
| Withdraws a recall, or reuses its ID for another one            | Removes the old one, but stops if more than 10 would go ([#2])                       |
| Puts another recall's title on a recall                         | Checks the title against the link and uses the link's words if they disagree ([#73]) |
| Sends a broken record                                           | Skips it with a warning, and fails the update if there are more than three ([#71])   |

That's a lot more code than a simple download, but a wrong recall is worse than a late one.

### Never make "no results" sound like "safe"

The worst case is a parent who finds nothing and assumes the product is fine, when the site just doesn't have it. So the site says what it doesn't cover wherever a search can come up empty:

- Search and My gear show how far back the recalls go. ([#58])
- Searching for formula used to return ski boots. Now it points to the FDA, which handles those recalls. ([#44])
- If the recall list fails to load, search says so. It used to show the newest recalls as if they matched. ([#46])
- CPSC's safety warnings aren't on the site yet, so an empty search links to them. ([#74])

### Search in the browser

About 1,000 recalls fit in one file, so the browser downloads it and searches there. A search service would cost money and be one more thing to break. Search handles typos, knows a "playpen" is a play yard, and lists the closest matches first. ([#50])

I've had to keep an eye on speed:

|                                                       | Before  | After  |
| ----------------------------------------------------- | ------- | ------ |
| Search code, compressed ([#39])                       | 27.6 KB | 3.9 KB |
| Recall file, compressed ([#68])                       | 370 KB  | 300 KB |
| First letter typed, on a simulated slow phone ([#72]) | 572 ms  | 124 ms |

The file grows with every recall, so this wouldn't work at ten times the size.

### Accessibility tests before every release

The site aims for WCAG 2.2 AA. New code can't go live until it passes more than 80 browser tests, which include accessibility scans at desktop and phone sizes. ([#6])

Passing them wasn't enough, though. The scanner was skipping every badge because it couldn't judge the text, and some were too faint to meet the standard. Five tests could pass without checking anything. When I tried search with the Orca screen reader, it often didn't read out the number of results, even though every test passed. All of that is fixed now, and each fix has its own test. ([#54], [#55], [#76])

## Smaller decisions

| Decision                                                      | Why                                                                                 | Cost                                              |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------- |
| Use NHTSA's full recall file, not its API                     | The API only looks up recalls by vehicle ([#29])                                    | A 15 MB download each day for 32 recalls          |
| Work out product types and hazards on every build             | A better rule fixes old recalls too ([#11], [#67])                                  | I have to watch for recalls that don't fit a type |
| Keep a My gear list in the link, after the "#"                | It never reaches a server, and it can be shared ([#45])                             | A saved link doesn't update when the list changes |
| Show smaller copies of photos, with the original a click away | One page went from 4.4 to 0.7 seconds on a slow connection ([#42])                  | Every new photo has to be downloaded and resized  |
| Give the build read-only access to the database               | It handles outside links and photos, so it shouldn't be able to change data ([#47]) | Two access tokens to look after                   |

## What went wrong

- My first filter never worked. I used settings from CPSC's website that its API ignores, so it sent back every recall since 1973, about 27 MB.
- A release could blank the search page for up to ten minutes, because the browser could load an old copy of the recall file with the new page. The file now gets a new name when its format changes. ([#41])
- 94 recalls had no hazard listed, including the Fisher-Price Rock 'n Play. The site only read the hazard paragraph, and the wording varies a lot. Reading the title too got that down to 30. ([#67])

## What still needs work

- There are no visit counts, so I don't know which parts people use.
- My gear can suggest the wrong product. I'd rather show too much than hide a real recall.
- I haven't tested with NVDA or VoiceOver yet.
- The lists of brands, food words and other names for products are kept by hand, so they'll miss some.

## Next

None of these are built yet:

1. Add CPSC's safety warnings, about 220 of them for children's products since 2018.
2. Show how to tell if yours is affected. Model numbers, dates and label locations are buried in long notices, and an AI model could pull them out during the daily update. The site would only show what appears word for word in the notice.
3. Sort My gear matches by how likely they are.
4. Count visits, without cookies or recording what people type.

[#1]: https://github.com/AdnapEngineering/astro-baby-item-recalls/pull/1
[#2]: https://github.com/AdnapEngineering/astro-baby-item-recalls/pull/2
[#3]: https://github.com/AdnapEngineering/astro-baby-item-recalls/pull/3
[#4]: https://github.com/AdnapEngineering/astro-baby-item-recalls/pull/4
[#6]: https://github.com/AdnapEngineering/astro-baby-item-recalls/pull/6
[#11]: https://github.com/AdnapEngineering/astro-baby-item-recalls/pull/11
[#29]: https://github.com/AdnapEngineering/astro-baby-item-recalls/pull/29
[#32]: https://github.com/AdnapEngineering/astro-baby-item-recalls/pull/32
[#34]: https://github.com/AdnapEngineering/astro-baby-item-recalls/pull/34
[#35]: https://github.com/AdnapEngineering/astro-baby-item-recalls/pull/35
[#39]: https://github.com/AdnapEngineering/astro-baby-item-recalls/pull/39
[#41]: https://github.com/AdnapEngineering/astro-baby-item-recalls/pull/41
[#42]: https://github.com/AdnapEngineering/astro-baby-item-recalls/pull/42
[#44]: https://github.com/AdnapEngineering/astro-baby-item-recalls/pull/44
[#45]: https://github.com/AdnapEngineering/astro-baby-item-recalls/pull/45
[#46]: https://github.com/AdnapEngineering/astro-baby-item-recalls/pull/46
[#47]: https://github.com/AdnapEngineering/astro-baby-item-recalls/pull/47
[#50]: https://github.com/AdnapEngineering/astro-baby-item-recalls/pull/50
[#54]: https://github.com/AdnapEngineering/astro-baby-item-recalls/pull/54
[#55]: https://github.com/AdnapEngineering/astro-baby-item-recalls/pull/55
[#58]: https://github.com/AdnapEngineering/astro-baby-item-recalls/pull/58
[#59]: https://github.com/AdnapEngineering/astro-baby-item-recalls/pull/59
[#61]: https://github.com/AdnapEngineering/astro-baby-item-recalls/pull/61
[#63]: https://github.com/AdnapEngineering/astro-baby-item-recalls/pull/63
[#67]: https://github.com/AdnapEngineering/astro-baby-item-recalls/pull/67
[#68]: https://github.com/AdnapEngineering/astro-baby-item-recalls/pull/68
[#71]: https://github.com/AdnapEngineering/astro-baby-item-recalls/pull/71
[#72]: https://github.com/AdnapEngineering/astro-baby-item-recalls/pull/72
[#73]: https://github.com/AdnapEngineering/astro-baby-item-recalls/pull/73
[#74]: https://github.com/AdnapEngineering/astro-baby-item-recalls/pull/74
[#76]: https://github.com/AdnapEngineering/astro-baby-item-recalls/pull/76
