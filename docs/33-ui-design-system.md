# FactoryApp UI Design System

**Status:** Adopted for the Android-first application UI  
**Implementation:** React Native Paper with Material Design 3  
**Layout direction:** Enterprise ERP, using Material 3 components

## Goals

- Provide consistent, accessible mobile controls across production stages.
- Keep operational screens information-dense without becoming visually cluttered.
- Use shared typography, color, spacing, elevation, and component behavior.
- Replace platform-dependent text glyphs with consistent vector icons.
- Keep business rules and data workflows separate from presentation components.

## Technology

- Expo + React Native + TypeScript
- React Native Paper for Material Design 3 components
- @expo/vector-icons / Material Community Icons for navigation and action icons
- Expo Router for application navigation
- Shared theme at src/theme/app-theme.ts

## Visual conventions

- Light theme initially, with dark theme deferred until requested.
- Teal primary color for primary actions and selected navigation.
- Neutral grey-blue surfaces for operational screens.
- Outlined fields for data entry.
- Clear section headings for measurements and optional references.
- Cards for grouped summaries and draft records.
- Snackbar feedback for non-blocking actions.
- Persistent bottom navigation with visible labels and Material icons.

## Component standards

Use React Native Paper components for common controls, including Text, TextInput, Button, Card, Chip, Banner, Dialog, Snackbar, List, and Divider.

Use shared theme tokens rather than introducing screen-specific colors and spacing values without a reason. Avoid mixing in web-only Material UI packages such as @mui/material.

Form screens open empty (or with the saved values when editing) every time. Screens under `app/(app)/` stay mounted after you leave them, so a form route passes `useFreshFormKey()` (`src/lib/use-fresh-form.ts`) as its form's `key`: leaving the screen gives the next opening a fresh form. Used by the mold, gauge, user, role, opening stock, machine and machine setup forms (owner 30 Nov: "new mold shows previous entery values on new mold add").

## Scope and boundaries

This design-system adoption changes presentation and component dependencies only. It does not authorize changes to Supabase schema, RLS, permissions, inventory posting, coil numbering policy, or manufacturing business rules.

Receiving remains a session-only draft preview until persistence and posting requirements are separately approved and implemented.
