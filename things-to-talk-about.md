## pricing
- plus / pro

## PLUS PERKS
    subscribed with plus just gets the nodes and how, why it works

## pro
    subscribed with pro get nodes, instructions, how to do it, what do you need to accomplish to make it work and also, the system analyze the project 
        the project system must give a codebase if there is no codebase found on how to implement that, and iwanted advance i wanted to make a pr(pull request) on the repo itself then they can merge it, but we need to ask for permission of the user itself for us to go with that, 


## THINGS TO CONSIDER

what if the nodes fail in n8n?
 - we need a error handling or we need to close the loophole and think something better for that, and i dont like it because we will lose a lot of users. 
        ## my fix for this is test engine before exporting

do i really need a anthropic key?
- cant my claude be the one to analyze then do those things for the system, if yes tell me why, and if no tell my why.


so i want users when there is a new update in their project or repo i want them to see a button to refresh their repo, its good if its in the card or when i open the card of the project itself and gets the new update of the project.
like in our next topic.

**NEXT TOPIC (owner, 2026-12-01/02): "Flow updates" — keep generated flows in sync when the repo changes.** Owner decisions:
1. When a push changes a flow's source files, the user gets an **in-app notification** that an automation they generated has an update, and the recommendation card / flow shows an **"Update flow"** action (instead of, or next to, "Generate flow"). No email for now.
2. An update **counts against the daily flow limit** (same work as generating).
3. **Suggest new automations** when new features appear in the code — **yes, but connected**: updates and related new suggestions must stay linked to the original flow as **versions** (v1, v2, …), so the first exported version is never wrecked or orphaned and stays downloadable.
4. Notifications in-app only (answered with 1).
Coordinator proposal already agreed in outline: push webhook marks affected flows "Update available" with the changed file and time; "Update flow" regenerates using the previous version as context so unchanged parts stay stable; "What changed" view (added/removed/changed nodes on the canvas + plain-language summary built by our code); version history with commit SHA; a "Check for updates" button for localhost (GitHub webhooks cannot reach it); direct push into the user's n8n stays NOT READY (`n8n.md`). Estimate 500-700k tokens (7-10% weekly), UI parts can go to OpenCode.
**Next step:** run the architect to scope this phase (data model for flow versions and update status, notification model, contract, design copy), then backend + OpenCode UI, then reviews.


so i dont really like the analyzation of the system, everything in the recommended i see a slack, so i want my system to check the existing codebase, that can be automated like literally ready for export, no creating slack account, or anything like that, we will categorize that, sample: ready / to setup nodes automations so the users knows the exported version of the generated is ready or the user will setup first for an account like slack and any other inconvenience. i see this as a problem for users because many users will expect the system is doing everything for them, but we will just let them know so they can see or they can be ready for what it is to be recommended.The changing value of the params is good i like the way it is on that. so i check the review before export its good. i just need for the instruction to really be good and users understand it, its a plain gray or white, i need UX for this one.

we need to give users a better instructions, if the nodes needs something like this, tell the user, for the automation to really work and avoid error, we need users to follow like the instructions, even telling users to create a google sheet account like that, set up the oauth like that for the nodes to work, we will give convinience to users in that way the users will feel that they are taken care of of everything that needs manual but we wont do everything we just need to let them know.

## we will talk about the feature proposal already so we can finalize 
## i need your brain also for this to work i want your take about these discussion 
