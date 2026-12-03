# Courses

Each course owns its page, code, styles, data, and course-specific integrations. Add future learning materials as a new folder under `courses/` rather than placing their files at the project root.

Suggested layout:

```text
courses/
  course-name/
    index.html
    assets/
      css/
      js/
      images/
    docs/
```

Keep integrations such as Firebase rules and feature pages inside the course that uses them. Put code in `shared/` only when it is generic and used by multiple courses; do not move course-specific wording or configuration there.