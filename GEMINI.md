# TrinityAIStudio — Project Rules

## 1. Strict Project Isolation (Mandatory)
- **Standalone Project**: `TrinityAIStudio` is a completely independent, individual project.
- **No Cross-Project Mixing**: NEVER mix, reference, import, copy, or carry over code, assets, configurations, patterns, assumptions, or memory from any other project created in other workspaces or conversations.
- **Self-Contained Scope**: Keep all source files, dependencies, configurations, and memory strictly within `TrinityAIStudio`. Do not read from or write to other project directories.

## 2. Persistent Memory & Continuous Improvement
- **Project Memory File**: Persistent memory for this project lives exclusively at `.agents/memory.md`.
- **Read & Apply**: Always apply the knowledge, preferences, decisions, and past lessons recorded in `.agents/memory.md` at the start of every task.
- **Update & Improve**: Whenever you learn something important about this project—such as user preferences, architectural decisions, conventions, recurring issues, or corrections/mistakes—update `.agents/memory.md` before finishing the task so future sessions improve continuously.
- **Keep Memory Concise**: Store high-signal, structured facts (not verbose logs) so `.agents/memory.md` stays compact and well within the 24 KB rule budget.

@[Project Memory](.agents/memory.md)
