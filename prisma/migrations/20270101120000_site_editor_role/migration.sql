-- "Edit" is now two roles. EDIT keeps articles and the homepage; SITE_EDIT also designs the whole site.
ALTER TYPE "Role" ADD VALUE 'SITE_EDIT' BEFORE 'EDIT';
