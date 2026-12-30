// The parked sessions on the server, each person's own: what a focus put aside, and the notes that bring them back.
import {
	allow,
	and,
	arr,
	type Context,
	constant,
	deny,
	EpochMs,
	epochNow,
	epochOf,
	eq,
	type FacetHost,
	invalid,
	method,
	NO_TIME,
	obj,
	opt,
	PersonId,
	type PiRoamPrincipal,
	queries,
	query,
	SessionId,
	str,
	type Tx,
} from "@earendil-works/pi-roam/v1";
import { Parking } from "../contract.ts";
import { adhdPlugin } from "../plugin.ts";

const PARKED_MAX = 50;

const Key = { person: PersonId, session: SessionId };

const Note = {
	name: str(),
	parkedAt: EpochMs,
	wanted: opt(str()),
	stands: opt(str()),
	upTo: EpochMs,
	words: str(),
};

const Rows = adhdPlugin.table("parked", { version: 1, columns: { ...Key, ...Note }, key: ["person", "session"] });

/** Batch writes are internal; the public Parking methods and parked row shape stay unchanged. */
const ParkingStore = adhdPlugin.local("parking-store", {
	version: 1,
	params: {},
	members: {
		rows: queries(obj({ session: SessionId, ...Note }), { of: obj({ person: PersonId }) }),
		park: method(obj({ person: PersonId, sessions: arr(obj({ session: SessionId, name: str() }), { max: 20 }) })),
		tell: method(obj({ ...Key, wanted: str(), stands: str(), upTo: EpochMs })),
		say: method(obj({ ...Key, words: str() })),
		take: method(obj(Key)),
	},
});

/** Serves `Parking`: each person has their own. */
export function serveParking(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(ParkingStore, (_params, self) => {
		const rows = self.table(Rows);
		const of = ({ person }: { person: PersonId }) => query(Rows).where((row) => eq(row.person, person));

		const write = async (change: (tx: Tx) => void, ctx: Context): Promise<null> =>
			self.tx(async (tx) => {
				change(tx);

				return Promise.resolve(null);
			}, ctx);

		return {
			rows: self.queries(rows, { map: ({ person: _person, ...note }) => note }, { of }),
			park: async ({ person, sessions }, ctx) =>
				self.tx(async (tx) => {
					// Check the whole batch against committed rows before publishing any entry to note writers.
					const { items } = await tx.page(rows, of({ person }), PARKED_MAX);
					const existing = new Set(items.map(({ session }) => session));
					const wanted = new Map(sessions.map(({ session, name }) => [session, name]));
					const fresh = [...wanted.keys()].filter((session) => !existing.has(session));

					if (existing.size + fresh.length > PARKED_MAX) {
						throw invalid("args", `at most ${String(PARKED_MAX)} sessions can be parked`);
					}

					// Keep the first occurrence's place in the batch and the last name, without replacing existing notes.
					const now = epochNow();
					let index = 0;

					for (const [session, name] of wanted) {
						if (existing.has(session)) {
							tx.update(rows, { person, session }, { name });
						} else {
							tx.put(rows, { person, session, name, parkedAt: epochOf(now + index), upTo: NO_TIME, words: "" });
							index += 1;
						}
					}

					return null;
				}, ctx),
			tell: async ({ person, session, ...standing }, ctx) =>
				write((tx) => {
					tx.update(rows, { person, session }, standing);
				}, ctx),
			say: async ({ person, session, words }, ctx) =>
				write((tx) => {
					tx.update(rows, { person, session }, { words });
				}, ctx),
			take: async ({ person, session }, ctx) =>
				write((tx) => {
					tx.deleteWhere(rows, (row) => and(eq(row.person, person), eq(row.session, session)));
				}, ctx),
		};
	});

	host.serve(
		Parking,
		(_params, _principal, { person }, self) => {
			const store = self.get(ParkingStore, {});

			return {
				parked: self.derive([self.liveQuery(store.rows.of, { person }, { first: PARKED_MAX })], ([{ rows }]) =>
					rows
						.map(({ wanted, stands, ...note }) => ({
							...note,
							standing: wanted === undefined || stands === undefined ? null : { wanted, stands },
						}))
						.sort((a, b) => a.parkedAt - b.parkedAt),
				),
				park: async ({ sessions }, ctx) => store.park({ person, sessions }, ctx),
				tell: async ({ session, standing, upTo }, ctx) => store.tell({ person, session, ...standing, upTo }, ctx),
				say: async ({ session, words }, ctx) => store.say({ person, session, words }, ctx),
				take: async ({ sessions }, ctx) => {
					for (const session of sessions) {
						await store.take({ person, session }, ctx);
					}

					return null;
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "person" ? allow({ person: principal.person }) : deny("parking is a person's")),
		},
	);
}
