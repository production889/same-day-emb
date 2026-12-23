# Importing files onto customers

**Customers > Import files from a folder** (`/admin/customers/import`) takes a folder of files that are
already matched to customers, adds the customers who are missing, and attaches the files to each one.

The folder holds `_customer-matches.csv` and one folder per customer. The spreadsheet's first row must stay:
`Match, Folder, File, Same Day OS customer, Old system name, Old system company, Old system email, Old system phone`
(other columns are ignored).

- Only rows whose **Match** is `Sure` are imported.
- **Same Day OS customer** names a customer already here, as `Name` or `Name / Company`. If it is empty,
  the old system email decides: a customer with that email gets the files, otherwise one is added.
- The preview saves nothing. It leaves a customer unticked when the email belongs to someone with another
  name, or when a new email comes with a phone or name already here.
- A customer already here keeps their details. Nothing is sent to customers or to Stripe.
- Running it again is safe: a file with the same name and contents is not added twice.
- 4 MB a file, and no DGT files. A bigger file (up to 25 MB) can be added on the customer's own page. Files are kept in
  the site's database, so check the database plan has room before a large import.

Code: rules in `src/domain/customer-import.ts`, page and routes in `src/app/admin/customers/import/`,
storage in `src/server/customer-import.ts`.
