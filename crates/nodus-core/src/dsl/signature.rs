use uuid::Uuid;

use crate::model::{Attribute, Operation, Parameter, Visibility};
use crate::{NodusError, Result};

/// Parses an inline UML attribute signature, e.g. `+ findCount: i32 = 0` or `- status: OrderStatus`.
pub fn parse_attribute(input: &str) -> Result<Attribute> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return Err(NodusError::Validation("attribute signature cannot be empty".into()));
    }

    let (visibility, rest) = split_visibility(trimmed);
    let (lhs, default_value) = match split_top_level_once(rest, '=') {
        Some((l, d)) => {
            let def = d.trim();
            (l.trim(), if def.is_empty() { None } else { Some(def.to_string()) })
        }
        None => (rest.trim(), None),
    };

    let (name, type_name) = match split_top_level_once(lhs, ':') {
        Some((n, t)) => (n.trim().to_string(), t.trim().to_string()),
        None => (lhs.trim().to_string(), "Any".to_string()),
    };

    if name.is_empty() {
        return Err(NodusError::Validation(format!(
            "missing attribute name in '{input}'"
        )));
    }

    Ok(Attribute {
        id: Uuid::new_v4(),
        visibility,
        name,
        type_name,
        default_value,
        is_static: false,
    })
}

/// Formats an attribute into canonical UML inline signature notation.
pub fn format_attribute(attr: &Attribute) -> String {
    let mut out = format!("{} {}: {}", attr.visibility.symbol(), attr.name, attr.type_name);
    if let Some(def) = &attr.default_value {
        if !def.is_empty() {
            out.push_str(" = ");
            out.push_str(def);
        }
    }
    out
}

/// Parses an inline UML operation signature, e.g. `+ findById(id: UUID): Option<User>`.
pub fn parse_operation(input: &str) -> Result<Operation> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return Err(NodusError::Validation("operation signature cannot be empty".into()));
    }

    let (visibility, rest) = split_visibility(trimmed);
    let open_paren = rest.find('(').ok_or_else(|| {
        NodusError::Validation(format!("operation signature '{input}' must contain '('"))
    })?;
    let name = rest[..open_paren].trim().to_string();
    if name.is_empty() {
        return Err(NodusError::Validation(format!(
            "missing operation name in '{input}'"
        )));
    }

    let close_paren = find_matching_paren(rest, open_paren).ok_or_else(|| {
        NodusError::Validation(format!("unclosed '(' in operation signature '{input}'"))
    })?;

    let params_str = rest[open_paren + 1..close_paren].trim();
    let params = parse_params(params_str)?;

    let after = rest[close_paren + 1..].trim();
    let return_type = if let Some(ret) = after.strip_prefix(':') {
        let r = ret.trim();
        if r.is_empty() {
            None
        } else {
            Some(r.to_string())
        }
    } else if after.is_empty() {
        None
    } else {
        return Err(NodusError::Validation(format!(
            "unexpected trailing tokens '{after}' in operation '{input}'"
        )));
    };

    Ok(Operation {
        id: Uuid::new_v4(),
        visibility,
        name,
        params,
        return_type,
        is_abstract: false,
        is_static: false,
    })
}

/// Formats an operation into canonical UML inline signature notation.
pub fn format_operation(op: &Operation) -> String {
    let params: Vec<String> = op
        .params
        .iter()
        .map(|p| {
            if p.type_name.is_empty() {
                p.name.clone()
            } else {
                format!("{}: {}", p.name, p.type_name)
            }
        })
        .collect();
    let mut out = format!("{} {}({})", op.visibility.symbol(), op.name, params.join(", "));
    if let Some(ret) = &op.return_type {
        if !ret.is_empty() {
            out.push_str(": ");
            out.push_str(ret);
        }
    }
    out
}

fn split_visibility(s: &str) -> (Visibility, &str) {
    let mut chars = s.chars();
    if let Some(first) = chars.next() {
        if let Some(vis) = Visibility::from_symbol(first) {
            return (vis, &s[first.len_utf8()..]);
        }
    }
    (Visibility::Public, s)
}

fn split_top_level_once(s: &str, sep: char) -> Option<(&str, &str)> {
    let mut angle_depth = 0usize;
    let mut paren_depth = 0usize;
    let mut bracket_depth = 0usize;
    for (idx, ch) in s.char_indices() {
        match ch {
            '<' => angle_depth += 1,
            '>' => angle_depth = angle_depth.saturating_sub(1),
            '(' => paren_depth += 1,
            ')' => paren_depth = paren_depth.saturating_sub(1),
            '[' => bracket_depth += 1,
            ']' => bracket_depth = bracket_depth.saturating_sub(1),
            c if c == sep && angle_depth == 0 && paren_depth == 0 && bracket_depth == 0 => {
                return Some((&s[..idx], &s[idx + c.len_utf8()..]));
            }
            _ => {}
        }
    }
    None
}

fn find_matching_paren(s: &str, open_idx: usize) -> Option<usize> {
    let mut depth = 0usize;
    for (offset, ch) in s[open_idx..].char_indices() {
        match ch {
            '(' => depth += 1,
            ')' => {
                depth = depth.saturating_sub(1);
                if depth == 0 {
                    return Some(open_idx + offset);
                }
            }
            _ => {}
        }
    }
    None
}

fn parse_params(params_str: &str) -> Result<Vec<Parameter>> {
    if params_str.is_empty() {
        return Ok(Vec::new());
    }
    let mut parts = Vec::new();
    let mut start = 0usize;
    let mut angle_depth = 0usize;
    let mut paren_depth = 0usize;
    let mut bracket_depth = 0usize;
    for (idx, ch) in params_str.char_indices() {
        match ch {
            '<' => angle_depth += 1,
            '>' => angle_depth = angle_depth.saturating_sub(1),
            '(' => paren_depth += 1,
            ')' => paren_depth = paren_depth.saturating_sub(1),
            '[' => bracket_depth += 1,
            ']' => bracket_depth = bracket_depth.saturating_sub(1),
            ',' if angle_depth == 0 && paren_depth == 0 && bracket_depth == 0 => {
                parts.push(params_str[start..idx].trim());
                start = idx + 1;
            }
            _ => {}
        }
    }
    parts.push(params_str[start..].trim());

    let mut params = Vec::new();
    for raw in parts {
        if raw.is_empty() {
            continue;
        }
        let (name, type_name) = match split_top_level_once(raw, ':') {
            Some((n, t)) => (n.trim().to_string(), t.trim().to_string()),
            None => (raw.to_string(), "Any".to_string()),
        };
        params.push(Parameter { name, type_name });
    }
    Ok(params)
}
