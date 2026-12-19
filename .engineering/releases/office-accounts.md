# Office accounts, plans and campuses

Only an operator does this, as the schema owner (ADR 0017). The API's own database role cannot.

```bash
export DATABASE_URL=<owner url>

# Add a school, or another campus of a school, or change its plan or name
node scripts/office.mjs campus dps-north pro DPS North

# Give someone an office account, or change what theirs may do
node scripts/office.mjs add dps-north <traqbus user id> admin Asha Rao
```

| Role | May do |
|---|---|
| `admin` | Everything in the office app |
| `transport` | Everything except the school's settings, the speed limit and removing people |
| `viewer` | Read only |

Plans allow 2 office accounts (essential), 5 (pro) or any number (enterprise). A school with no plan has no limit. The script refuses to go over it, or to leave a school with no admin.

- The user id is the one in `identities` for that person's login.
- For a person who runs several campuses, add them to each school with the same user id. The app then shows a school picker and a campus summary.
- To remove an account, use [remove-access](remove-access.md). It frees the seat. After it, check an admin is left: removing the last one by SQL is not stopped.
