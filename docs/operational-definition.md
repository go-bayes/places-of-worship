# Operational definition of a place of worship

**At a specified time, a place of worship is a reproducibly mappable site for which source evidence supports recurring religious worship by or for a community.**

Current version: 0.1.7. Adopted: 2026-11-16.

## Purpose and entity

A definition serves a purpose. This project investigates how sites of collective worship affect communities who express religious piety there. As such our quetions are functional. Answering a functional question demands consistent counting of such sites across places and times, which in turn demands an operational definition for places of worship.

For our purposes, we operationally define a place of worship (PoW) is an entity described by six basic attributes:

- **Spatial:** where it is and at what precision.
- **Temporal:** when it existed, when worship recurred, and when it changed -- and at what precision.
- **Worship:** which recurring worship occurs and how often -- at a place, at specific points in time.
- **Community:** by or for whom that worship occurs.
- **Functional:** How the site does for that community, which is the matter the project exists to study.
- **Relational:** links to organisations and congregations, to preceding and succeeding places of worship, and to the components of a "coherent worship complex".

When we cannot give an exact answer for an attribute, such as where a place stood or when worship took place there, the reason is generally one of two kinds. Either our evidence is incomplete, or the concept itself has no sharp boundary. We call the first reason: *uncertainty*. We call the second reason *vagueness*. We record each reason in different ways, as follows.

*Uncertainty* applies to settings in which there is a fact of the matter yet our evidence about it is incomplete. Suppose a directory lists a church in 1925 and again in 1935, yet there is no source that covers the years in between. Either worship continued as this place in 1930 or it did not; we cannot, from the records, decide. A chapel demolished in the 1960s may be linked to a street but without an address, so its point is uncertain by the length of that street. We note that better evidence reduces *uncertainty*: another directory, a parish register, a dated photograph would fill in the gap, assuming these sources themselves are credible. We record *uncertainty* as bounds and confidence: the earliest and latest supported dates, the precision of a location, and a reviewer's confidence that a claim holds.

*Vagueness* applies to when the boundary of the concept itself is indistinct, such that more evidence cannot settle the question. Whether a festival held once a year counts as recurring worship, where a complex of temple buildings ends, and on what day the Metropolitan Cathedral became a place of worship during the 240 years of its construction are questions of this kind. A complete record of the facts would leave each question here open. A stated rule reduces *vagueness*. The criteria, the rules on identity over time and the worked examples below are such rules, and each carries the date of its ruling.

We distinguish *uncertainty* and *vagueness* from each other because each type of uncertaintly requires a different fix.  When two studies count PoW's differently, the difference may come from the evidence (*uncertainty*) or from the rules (*vagueness*). If we recorded a rule's choice as low confidence, or a gap in the evidence as a rule, a reader could not tell which type of uncertianty is implied, and as such, whether the fix requires new data (uncertainty) or concpetual agreement (vagueness). Keeping them apart lets a reader tell whether new evidence or a different rule would change a result.

A unique identifier tracks a place of worship through time. Attributes change, but the identifier persists; it changes only when the entity itself changes, as defined under *Identity over time*. The [2026-09-22 discussion of counting places and coherent worship complexes](development/pow-counting-and-complexes-discussion-2026-09-22.md) works through examples. Version 0.1.6 adopted that discussion's rules for replacement venues and shared rooms; the boundary of a "coherent worship complex" remains open there.

## Criteria

Allowing for uncertainty, a site meets our definition of a place of worship when source evidence supports *all three* of the following criteria:

1. **Reproducibly mappable site.** Preserved location evidence allows investigators to identify the same physical place at the spatial precision required by the study. The site may be a building, parcel, compound, room, adapted or shared venue, temporary structure, or natural place. A vehicle or other mobile venue is not a site, though a stop it returns to may be (see *Identity over time*; ruling, 2026-11-16).
2. **Recurring religious worship.** Evidence supports repeated or established worship use. Weekly services, seasonal practice, and an established annual pilgrimage may each qualify; uncertain recurrence remains provisional.
   - For census-year derivation, a recorded period of worship at any known frequency establishes the place as in use for the years it covers, with each year carrying a level of use: *regular* (weekly or more, monthly, or several times a year) or *intermittent* (annual or occasional). Only a period whose frequency of use is uncertain covers its years without establishing use; those years derive as uncertain until a reviewer decides on the evidence (rulings R-F1 and R-F1′, 2026-09-03).
   - Each period states whether it covers its years *throughout* or places worship *somewhere within* them. "The 1920s" may mean either: only the first establishes each year, whereas the second derives every year of the decade as uncertain until narrowed (ruling, 2026-09-22).
3. **Worship by or for a community.** Worship occurs by or for a congregation, resident religious community, or defined institutional population. *For* admits worship conducted on a community's behalf: a chaplaincy serving a hospital, prison, or military population, or a ritual specialist performing worship for a community that does not assemble as a congregation. The criterion therefore does not presuppose that the community is the agent of worship, and restricted access is compatible with community use.

### Evidence, privacy, and limits

Private devotion, religious affiliation, sacred significance, religious architecture, an organisation's address, and a one-off ceremony are candidate evidence only, assessed against all three criteria. By "evidence" we mean public evidence. Privacy, access, and cultural rules govern collection, storage, and publication, and we respect privacy.

Because the project is at an early stage and has not yet been able to consult the communities whose places it classifies, we currently apply the same criteria to every community's sites. Each ruling is provisional and open to revision on the advice of the community concerned (recorded 2026-11-16). **That a place cannot meet our standard of reproducible evidence does not entail that it is not a community's place of worship.** Our definition is relative to our interests and purposes, which are inevitably limited.

### Cemeteries and homes

Two kinds of site call for a stated default ruling: cemeteries and homes. Both may enter our record as *candidate* places of worship from any source, and both become places of worship only when evidence shows recurring worship by or for a community there. Silence in the sources, as when OpenStreetMap enters a cemetery as a place of worship, leaves the site uncertain. The definition sets no default inclusion by tradition or site type, since that would judge identity by a silent heuristic, which the project forbids.

Under criterion 3, a household is not a community: a family altar or household shrine is private devotion, however regular, and does not establish a place of worship. A corporate kin group worshipping at a shared site (a lineage, clan, *gens*, or hapū) *is* a community; the household exclusion reaches only a domestic unit worshipping for itself. The test between the two is residence: a household is one co-resident domestic unit, whatever its size, whereas criterion 3 requires worship by or for people of more than one household. A site therefore counts when worship there is by or for people beyond one household, and does not count when its worshippers are restricted to the place's residents. Accordingly, a home counts when it hosts worship by or for a community beyond the household (as a house church does, or a great house where the district gathers). A cemetery counts when recurring rites for a community occur there, at whatever frequency the evidence supports, and fails criterion 2 when it serves burial and secular commemoration alone (ruling, 2026-09-22).

Our rationale for excluding households belongs on record. Fustel de Coulanges describes the religion of the ancient city as lodged first in the hearth cult of each household and then in the shared cults of the *gens*, the phratry, and the city. Hearth worship of that kind is religion, and on Fustel's account it was socially consequential at the origins of the ancient city. We exclude it as a PoW because a household is not a community location in the project's sense: were every household with a shrine a site, the count of places of worship in a city would equal the count of its households and would measure population rather than the organisation of religion. For our questions, domestic worship is a property of a population: the prevalence of worship at home in a community at a time. The shift Fustel describes, from religion located in households to religion located in shared sites, is measurable only if domestic worship is recorded at the community or area level alongside the count of shared sites; recorded as sites, it would be invisible, drowned in its own denominator. Moreover, public, reproducible location evidence for private hearths does not exist for the ancient city, and would be forbidden to collect for living households. What the sources describe is evidence about the institution, which the record can hold for a population yet cannot hold as a site (ruling, 2026-09-22).

This case illustrates the necessary arbitrariness in defining a PoW. Properties of things should not depend on whether they can be observed, at least not for ordinary middle-sized dry goods (the physical world people inhabit). Yet without defined, measurable units we cannot count, and consistent counting is needed for the science this work hopes to support.

## Identity over time

### Continuity, dormancy, and ending

We treat a place of worship as one entity at one site. Its identifier follows it through changes in its fabric, organisations, communities, and activity:

- **Physical changes within the site.** Under criterion 1, the site is the unit at the spatial precision the study requires. A building burnt down and rebuilt, restored, enlarged, or shifted within its parcel or compound remains the same place of worship, with spatial and other changes dated as attributes.
- **Changes of community.** A change of religion, denomination, congregation, or organisation while worship continues at the site is dated as a change in community attributes, not a new entity.
- **Dormancy.** Inactivity is also an attribute. A place whose worship has ceased while its site stands and no other use has claimed it is inactive, keeps its identifier, and returns to active if worship resumes; otherwise it remains dormant. We expect investigators to use worship recurrence rates (and their confidence levels) as the relevant functional indicators. Holding a site identifier does not imply that a place remains active; it implies only that, on the evidence as judged, the site was at some time used by or for a community for recurring worship.

There is inherent vagueness in how much change makes a new entity. A building moved across five paddocks to a new owner, with or without a change of denomination, and a site that stays put while changing both ownership and denomination, are vague cases that need rules; the rule for changes of community settles the second only while worship continues. Such rulings rarely affect regional cross-sectional counts, though they can matter for longitudinal analyses.

A place of worship **ends** (and is not merely dormant) when its recurring worship ceases and the site is destroyed, repurposed, or abandoned, with no community continuing or succeeding to its worship use there. The definition sets no duration threshold: whether a long gap is an inactive period or an end is a reviewer's recorded judgement on the evidence, keeping both the basis and the alternative. A later recurrence of worship at the same location by a community without succession to the earlier use is a new place of worship with its own identifier, linked to the earlier one by location (as with Mexico City's Metropolitan Cathedral, built over the Templo Mayor). Location alone never establishes identity: the ground is a spatial attribute, and a place of worship is more than its ground (ruling, 2026-09-22).

### Moves to another site

Shifting a building within the same parcel or compound keeps the same site and identifier. A move to a distinct property, whether across town or overseas, keeps neither the site nor its identifier: the identifier stays with the site, while the community's continuity lives in a relational link (ruling, 2026-09-22).

At the origin, the earlier entity stays in the record as inactive or ended. At the destination, one of three cases applies:

- **No existing place of worship:** the move initiates a new place of worship with a new identifier, linked to its predecessor.
- **Succession to an existing place of worship:** if the record already holds an active or inactive place of worship at the destination and the moving community succeeds to its worship use there, the community becomes a further community of that place and takes no new identifier; a link back to its former site records the move (see the Transitional Cathedral below).
- **No succession to an earlier place of worship:** if the destination held an earlier place of worship and the moving community does not succeed to that use, it founds a new place of worship with its own identifier, linked to the earlier place by location.

### Not a building, organisation, or vehicle

A place of worship is neither a building nor an organisation. An organisation may conduct worship in many places; each mappable place of collective worship is its own unit, with organisations and congregations recorded as linked entities. Conversely, a building or compound may hold several places of worship, each at its own site within it, as in a hospital with a chapel and a separate prayer room. A room shared by several communities, at the same hours or at different ones, counts as a single place of worship with several community attributes.

Nor is a place of worship a vehicle. A vehicle or other mobile venue carries worship from place to place and gives investigators no fixed place to find again, so under criterion 1 it is not a site. Where worship by or for a community recurs at a stop the vehicle returns to, that stop is the site and may be a place of worship, with the vehicle recorded as a linked entity like an organisation. A vehicle with no recurring stop yields no place of worship, however regular its worship; its activity is evidence about the organisation that runs it (ruling, 2026-11-16).

### Evidence and review decisions

To count as a place of worship, a site must have evidence (with uncertainty) of recurring collective worship at some point in time. Most records currently on religionmap.org come from OpenStreetMap, which indicates only that someone thought, perhaps erroneously, that a location matched OpenStreetMap's ill-defined place-of-worship tag. Taken as a whole, that evidence is uncertain, and OpenStreetMap gives uncertain and inconsistent evidence for temporal bounds. Moreover, whether worship at a location continues an earlier place of worship is always an inference from evidence about the site, the community, and its practice.

**Our project therefore records identity as an explicit, revisable review decision, requiring a stated basis for the attributes claimed for each mapped location.**

### A comment on geography

We use "mappable" to denote geography, which brings two complications.

First, geography is often uncertain for historic places: streets are built or renamed, towns empty, and civilisations fall to ruins and are replaced. Fortunately, longitude and latitude remain constant. To handle spatial uncertainty we allow spatial uncertainty bands around any point, alongside temporal uncertainty bands (which we have yet to decide how to represent visually, even as the data are collected).

Second, a single point may not be precise enough. Within one plotted point we count one place of worship per distinct worship space, unless those spaces are components of one coherent worship complex, in which case the complex counts once. Two communities with their own rooms are ordinary evidence of two spaces; one room used by two communities is one space with two community attributes. Two distinct hospital chapels known only to the same hospital centroid therefore remain two places of worship drawn at the same point: identity requires evidence about the places the point represents (recorded 2026-09-22). The rationale is not that this carves nature at a joint, but that sharing a place of worship has different social consequences from keeping separate ones, and the count should register that difference.

### Worked examples

These examples clarify the inevitably arbitrary rules governing vague cases (recalling that uncertainty requires a distinct parameter for each attribute). Each states the arrangement, the count of identifiers, and the supporting rule. They are the cases reviewers encounter most often, and most often count wrongly.

**Continuity, succession, and moves**

- **ChristChurch Cathedral and the Transitional Cathedral, Christchurch.** Two. The cathedral in Cathedral Square is one place of worship. It has been inactive since the 2011 earthquakes, becomes active again if its community returns after reinstatement or another community succeeds to worship there, and ends only if none does and the site is destroyed, repurposed, or abandoned. The Transitional Cathedral ("Cardboard Cathedral"), opened in August 2013, stands at Latimer Square on the site of St John the Baptist Church, consecrated in 1865 and demolished after the February 2011 earthquake. The place at Latimer Square therefore begins with St John's, not in 2013. St John's parish gave the site on the understanding that the building would pass to the parish once the cathedral in the Square is reinstated; most of St John's congregation voted in 2018 to leave the diocese, and in 2023 the diocese dissolved the parish and transferred its responsibilities to the cathedral. The cathedral's worship at Latimer Square thus succeeds to the parish's use, so the place has not ended: the years between demolition and opening are an inactive period, the cardboard building is a new structure on a continuing site, and the cathedral congregation is a second community there, linked to the inactive cathedral in the Square. Both places count while both are in use, and the Latimer Square place counts for as long as worship continues there, whether or not the cathedral in the Square reopens.
- **Hagia Sophia, Istanbul.** One. A church from the fourth century, a Latin church from 1204 to 1261, Orthodox again to 1453, a mosque to 1935, a museum to 2020, and a mosque since. Each conversion continued worship at the site under a new community and is a dated change of community and worship attributes; the museum years are an inactive period; one identifier throughout.
- **The Templo Mayor and the Metropolitan Cathedral, Mexico City.** Two. The Templo Mayor was enlarged and rebuilt over its earlier stages some seven times between the fourteenth century and 1521: one place of worship with dated structures, orientations, and rituals. Its worship ended with its destruction after the conquest. The cathedral, begun in 1573 within the Aztec sacred precinct and built in part from the temple's stone, is a new place of worship with no succession to the earlier use, born across the decades of its construction and dated as an interval. The reused fabric and shared ground are relational attributes, and neither makes the two places one.
- **A building moved within its site.** One. A church shifted within its parcel is the same place of worship; the move is a dated spatial attribute.
- **A room that passes from Catholic to shared use.** One. The change of community is dated; the identifier stays.

**Shared rooms, multi-space buildings, and complexes**

- **A hospital prayer room shared by Muslims and Catholics, at the same hours or at different ones.** One, multi-faith, with the communities, rituals, and schedules as attributes. Private prayer and last rites conducted there are worship attributes of that place. An isolated bedside rite elsewhere in the hospital is evidence of activity to assess against criterion 2, and by itself no place.
- **A hospital with a distinct Catholic chapel and a distinct Muslim prayer room.** Two. Each room is its own site within the building; the hospital's roof and ownership unite nothing.
- **A cathedral whose nave serves the diocese and whose side chapel serves a Polish congregation.** One. Both spaces are components of the cathedral, and the second community is a community attribute of the complex. The same two communities in a hospital's separate chapel and prayer room count two, because those spaces are separately established inside a facility whose purpose is not worship.
- **A hospital chaplaincy suite with a chapel and a prayer room off one lobby, run as one spiritual-care centre.** One. The spaces are organised together as a worship precinct, so they form a coherent worship complex within the hospital, with two community attributes. This is the boundary case a hospital reviewer meets first, and the judgement is recorded with its basis.
- **A cathedral with several altars, a convent with several worship rooms, a worship campus with several buildings, or three adjacent temple buildings forming one coherent worship complex.** One each. The components and their differing rituals and recurrence are attributes of the complex, recorded when the source distinguishes them and never required at entry. Recorded component activity keeps its scope and is never summed, since one ceremony can appear under several components; the complex counts at most once at an observation time.
- **Two adjacent, independently established places of worship.** Two. Adjacency, shared ownership, and a common roof establish no complex. Where a coherent complex ends remains open, and the [counting discussion](development/pow-counting-and-complexes-discussion-2026-09-22.md) works through it.
- **Two distinct hospital chapels known only to the same hospital centroid.** Two, drawn at one point, as above.

**Cemeteries and mobile venues**

- **A municipal cemetery where families keep Obon, Qingming, All Souls, or Día de Muertos rites.** One, with intermittent use. The rites recur on a calendar the community keeps, so the cemetery meets criteria 2 and 3 and derives present at the intermittent level under R-F1′; each study's threshold decides whether it counts. A cemetery used only for burial and secular commemoration is no place of worship. Likewise, rites such as *mizuko kuyō*, performed at a temple by individuals visiting separately over time, count through the temple as asynchronous community use of one site.
- **A churchyard or a temple cemetery.** None of its own. The burial ground is a component of the coherent worship complex and never counts separately.
- **A "Sukkah Mobile", a vehicle that invites passers-by to "Come Make a Blessing on the Lulav".** Parked at the same corner through Sukkot each year: one, at the corner, with intermittent use, and the vehicle recorded as a linked entity. The visitors come separately to make the blessing, which is asynchronous community use of one site, as at the temple where *mizuko kuyō* is performed. Roaming with no fixed stop: none. A vehicle is not a site, and its activity is evidence about the organisation that runs it.

**Homes, kin groups, and households**

- **A home.** One when it is a house church: an apartment where a congregation meets, or a room used weekly by a fellowship, with the identifier attached to the dwelling as a site and privacy rules governing publication. None when it holds a family altar or a household shrine, because the household is not a community for criterion 3, whatever the regularity of its devotion.
- **An ancestral hall, a lineage's *citang* at Qingming, the tomb of a *gens* at the Parentalia, a marae's urupā.** One each. A corporate kin group beyond one household is a community for criterion 3, the rites recur, and the site is mappable. A reviewer who reads "household" as reaching these has misread the rule.
- **The household hearth: a *lararium*, a *butsudan*, a Hindu home shrine.** None as a site. Where documented for a population, domestic worship is recorded as an attribute of that community or area, so that the balance between worship at home and worship at shared sites can be studied. A large household is judged by the residence test: a joint-family compound of dozens whose worshippers are its residents alone is one household and counts none, however many they are; a Roman *familia* whose non-resident clients join its cult, or a great house where the district gathers, is a place, because worship there is by or for people of more than one household. A resident lineage group is counted by the same test: its compound is a household, and its ancestral hall, used by the lineage's several households, is a place.

## Measurement over time

The analytical unit is a place of worship's time-indexed **worship-function state**. Record physical existence, worship use, location, organisations, congregations, timing, and uncertainty as distinct claims. The `site_id` identifies the place of worship as an entity; dated occupancy records give the years its site was in use, and geometry history dates changes within the site.

Source records, OpenStreetMap objects, and field observations provide evidence about the worship-function state, and reviewer acceptance establishes supported claims as recorded states and longitudinal events. An accepted record may preserve a time-bounded history after worship use ends. Preserve the source or community description alongside any project classification.

**Our purpose here is to record evidence for the attributes of places of worship consistently, and allow investigators to decide which frequency and confidence combinations meet their criteria for counting.** Counting follows from the recorded attributes and a study's declared rule: each study states its target population, observation times, evidence standard, and filters. That holds for our own studies, and it is how groups whose interests and purposes differ from ours can use the same data: we record the attributes and their imprecision, and each study derives its counts from them.

The [confidence standard](confidence-standard.md) is the companion to this definition: it states how sure the project is that a recorded site meets the definition, how that confidence is scored, calibrated, and validated, and under which standard version each recorded judgement was made. The [summary of AI assistance in the research pipeline](ai-assisted-research.md) states which judgements models make and where people decide.

The distinction between uncertainty and vagueness applies directly to dating. Usually we face uncertainty: the event had a sharp boundary that the sources fail to date, so we record the earliest and latest supported dates and the estimate's coverage, as the decade rule under criterion 2 requires. Sometimes we face vagueness: the event itself had no sharp boundary. Construction of the Cathedral of Mexico ran from 1573 to 1813, with no clear day on which the site became a cathedral; its development was gradual. Where there is vagueness, our three criteria and worked examples remove it even as sources may leave uncertainty (ruling, 2026-09-22). Years with no evidence of activity yield "unknown" rather than confident zeros.

A country is an index derived from location; a country, and data collected at country level by country-level authorities, are declared relational attributes. Each record carries the present-day country under its point, resolved from location at entry and recoverable from geometry at any later time. Where a study needs the polity a place stood in at a given date, that is a separate time-indexed claim recorded with the place's history (recorded 2026-09-22).

## Acknowledgements

This definition is a product of the Places of Worship project. It draws on the team's discussions during 2026 among JB, JW, André Brescancini De Vito and Guy Lavender Forsyth. The notes to earlier versions record the sources of particular ideas.

## Version history

Versioned snapshots preserve the rule used by each study: [version 0.1.7](development/place-of-worship-definition-2026-11-16-v0.1.7.md), [version 0.1.6](development/place-of-worship-definition-2026-09-22-v0.1.6.md), [version 0.1.5](development/place-of-worship-definition-2026-09-03-v0.1.5.md), [version 0.1.4](development/place-of-worship-definition-2026-09-01-v0.1.4.md), [version 0.1.3](development/place-of-worship-definition-2026-08-31-v0.1.3.md), [version 0.1.2](development/place-of-worship-definition-2026-08-27-v0.1.2.md), [version 0.1.1](development/place-of-worship-definition-2026-08-27-v0.1.1.md), [version 0.1.0](development/place-of-worship-definition-2026-08-27.md), and the [version 0.0.1 discussion draft](development/place-of-worship-definition-2026-08-22.md). A later revision records its implications for accepted states, event derivations, study populations, and earlier estimates.

Version 0.1.6 (2026-09-22) added the section on purpose and entity, restated identity as continuity of the place of worship at its site, with a stated end condition, conversion as an attribute change, a new identifier at a new site, and worked examples, folded amendment R-F1′ and the country index into the canonical text, and stated the shared-point rule. Its revision note lists the implementation that lagged the definition at adoption. Since 2026-10-19 the occupancy validator follows version 0.1.6, and reviewers' identity decisions take its bases and refuse `relocation` on new decisions; the [human review and release design](development/human-review-and-release.md) records the reconciliation that remains.

Version 0.1.7 (2026-11-16) made five changes:

1. **Mobile venues.** A vehicle is not a site, a stop it returns to may be, and the vehicle is recorded as a linked entity. The rule follows from criterion 1 and treats vehicles as the definition already treats organisations; the Sukkah Mobile example illustrates it.
2. **Christchurch example and succession on a move.** Public sources show that the Transitional Cathedral stands on the site of St John the Baptist Church and succeeds to the parish's use, so the Latimer Square place begins with St John's and the count remains two. *Identity over time* now states the general rule: a community that moves to a site already holding a place of worship, and succeeds to its use, becomes a further community of that place rather than founding a new one. The cathedral's name now follows its own spelling ("ChristChurch Cathedral").
3. **Acknowledgements.** Records who developed the definition during 2026.
4. **Implementation status.** Corrects the implementation note in the version 0.1.6 entry.
5. **Community advice.** Restores in general form the call for community advice from version 0.1.0: until the project can consult the communities whose places it classifies, it applies the same criteria to every community's sites, and each ruling stays provisional and open to revision on the advice of the community concerned.

A study that counted the Transitional Cathedral as a place founded in 2013 under version 0.1.6 states which version it used: under version 0.1.7 the same place carries St John's history, which changes the place's age and turnover, not the count.
