# 1. Project Overview

## Purpose
FactoryApp is an Android-first mobile ERP for a steel/pipe manufacturing operation. It is intended to connect receiving, inventory, production processes, quality, wastage, finished goods, sales and dispatch through one shared cloud database.

## Product scope
- First target: Android APK.
- Future target: iOS using the same Expo React Native codebase.
- Multiple simultaneous users with shared central records.
- Online-first operation.
- Supabase is the selected backend.
- Free-tier services may be used during development and pilot; production infrastructure must be upgraded when operational reliability, backup, restore, capacity or support requirements require it.

## Core principles
1. One central PostgreSQL source of truth.
2. Stock movements are auditable and traceable.
3. Every production transformation preserves batch genealogy.
4. Authorization is enforced at the database boundary.
5. Critical operations are atomic and safe under concurrent users.
6. Mobile workflows should be practical for factory-floor users.

## Initial modules
Authentication and roles; master data; receiving; inventory; production; batch genealogy; QC; wastage; sales; dispatch; reports; audit.

## Out of scope for initial build
Windows/web application, offline-first synchronization, machine/scale integrations, AI forecasting and unapproved advanced accounting or maintenance features.

## Source status
This document summarizes the agreed project direction and the supplied Factory ERP development guide. See the functional requirements and open decisions documents for detail and unresolved items.
