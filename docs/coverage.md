# Data coverage

Built 2026-12-03 from the OpenHalalan `data-latest` release.

## Sources

- `NLE_Winners_2004-2025.csv`: every local winner 2001-2025 (names, party, sex, no votes).
- `NLE_Vote_Counts_2007-2025.csv.gz`: every candidate with votes, usable from 2010. Province-level races are reported per city and summed here; national races are summed per province.

## Per election

| Year | Winners | Candidacies | Contests | Towns | Winners linked to a vote row | Unlinked winners | Winners inferred from votes | Vote-only candidates |
|---|---|---|---|---|---|---|---|---|
| 2001 | 17,490 | 17,490 | 5,126 | 1,605 | 0 (0%) | 17,490 | 0 | 0 |
| 2004 | 17,368 | 17,368 | 5,090 | 1,596 | 0 (0%) | 17,368 | 0 | 0 |
| 2007 | 16,608 | 16,608 | 4,886 | 1,515 | 0 (0%) | 16,608 | 0 | 0 |
| 2010 | 17,591 | 36,641 | 5,321 | 1,609 | 10,299 (59%) | 7,195 | 97 | 19,050 |
| 2013 | 17,697 | 42,913 | 5,622 | 1,626 | 14,494 (82%) | 2,657 | 546 | 25,216 |
| 2016 | 17,784 | 44,708 | 5,571 | 1,633 | 17,760 (100%) | 0 | 24 | 26,924 |
| 2019 | 17,841 | 43,563 | 5,568 | 1,634 | 17,781 (100%) | 0 | 60 | 25,722 |
| 2022 | 17,829 | 46,163 | 5,580 | 1,634 | 17,803 (100%) | 1 | 25 | 28,334 |
| 2025 | 17,832 | 41,257 | 5,628 | 1,637 | 17,806 (100%) | 1 | 25 | 23,425 |

Linked = the winner was found among that contest's vote rows (exact name, unique surname, or first-name prefix). Unlinked winners keep their seat but have no vote count. Inferred = the winners file has no row for the contest, so the top candidates by votes are marked as winners using the seat count seen in other years. Before 2010 no vote data exists.

The 2010 and 2013 winners files list many city officials under a neighboring town, another province or no town. 367 officials of 2010 and 1,665 of 2013 were moved to the place whose ballot they were on (`scripts/lib/relocate.ts`), and 18 rows repeated word for word were dropped. Without this the same people were counted again as inferred winners.

## Persons

172,798 persons from 306,711 candidacies. How each candidacy after a person's first was attached:

| Confidence | Candidacies | Rule |
|---|---|---|
| exact | 65,313 | same surname, first name and middle name in the same province |
| strong | 65,327 | same first name in a town already seen, or nickname/prefix with matching middle name |
| weak | 3,273 | nickname/prefix of first name in a town already seen |
| new | 172,798 | first candidacy of a person |

Repeat politicians (2+ candidacies): 65,697. Winners of 5+ elections: 4,033.

## Known gaps

- 2010 vote counts cover about two thirds of towns; 2013 about 90%. Missing towns still list winners, without votes.
- 2025 `rank` in the source is unreliable and is ignored; ranks here are recomputed from votes.
- 2010 and 2013 still hold errors that the vote file cannot settle: about 40 to 50 extra House members per election who held other offices or districts, officials of towns without vote rows who stay under the neighboring town, several hundred councilors with no town, and about 11 extra mayors in 2013. A few rows repeated word for word also remain in 2004 (9), 2007 (10) and 2025 (2).
- The 2004, 2007, 2010 and 2013 winners files put surname particles in the middle name ("CRUZ, JUAN SANTOS DE LA"). 1,468 officials (373 in 2004, 348 in 2007, 380 in 2010, 367 in 2013) have their surname back ("DELA CRUZ, JUAN SANTOS"), because the files that keep particles hold that surname (`scripts/lib/particles.ts`). About 30 rows whose middle name ends like a particle are left as listed, because no other file has that surname ("BIRUAR, ADNAN AL") or the person is listed without it. Middle names were not changed: the files mostly drop their particles ("CRUZ" for DELA CRUZ) until 2022, so a child of a DELA CRUZ mother can still count with the CRUZ family.
- "DELA CRUZ" and "DE LA CRUZ" are kept as the files spell them and count as two surnames, in every election.
- Party list rows are organizations, not people, and are only shown as vote totals.
- Representatives and board members are elected per legislative district. From 2010 the vote file names the district and its towns, and a city with its own district (Cebu City, Quezon City, Mandaue) is treated as that city's contest. Before 2010 the winners file has no district, so a province's representatives sit in one district-less contest and the member towns are borrowed from the nearest later election.
- Two people with the same surname and first name in the same province but different towns are kept separate; nicknames that are not prefixes ("ATTING" for ROBERTO) create separate persons. See `match` on each candidacy.
