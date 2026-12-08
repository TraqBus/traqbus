# Traqbus FAQ (draft for the public site)

Status: draft. Before publishing, check every answer marked [verify] against shipped behaviour.

## For schools

**Do we need to install GPS hardware?**
No. A phone carried by the attendant or the driver is enough to track the bus. If your buses
already have an AIS-140 tracker or a GPS vendor, Traqbus can use that data instead, so you do
not pay for a second device.

**Does Traqbus make our buses AIS-140 compliant?**
No. Where your state requires an AIS-140 tracker and panic button, you still need a certified
device. Traqbus reads that device's data, keeps the records, and helps you produce compliance
reports. Phone tracking never silently replaces a required device.

**How fast are updates?**
Phones send a position every few seconds while a trip is active. If no update arrives for 30
seconds, parents see the bus marked as delayed instead of a stale position shown as live.

**What happens with no mobile signal?**
[verify] The phone keeps its positions and sends them when the signal returns. Parents see
"delayed" until fresh data arrives.

**Battery and data use on the phone?** [verify after the native app]

**What if the phone is lost or a staff member leaves?**
Remove their access in the admin dashboard. Their login stops working immediately.

**How long does setup take?** [verify]

**What does it cost?** [pricing page]

## For parents

**Who can see my child's bus?**
Only the guardians the school links to your child. You see the bus only during your child's
trip. Before the trip starts and after it ends, no location is shown.

**Can I track more than one child?**
Yes. One account shows every child the school links to you.

**The app says "Delayed". What does it mean?**
The bus has not reported in the last 30 seconds. This is usually a weak signal. The last known
position is shown with its age.

**How long is location kept?** [retention policy, verify]
