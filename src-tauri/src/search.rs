//! 전체 검색: 모든 메모의 제목·본문 글자를 대소문자 무시로 찾는다. 읽기만 하며 아무것도 바꾸지 않는다.
use crate::error::Result;
use crate::store::{NoteFile, EXT};
use serde::Serialize;
use serde_json::Value;
use std::fs;
use std::path::Path;

/// 이보다 큰 파일은 검색에서 건너뛴다(개인 메모에서는 나올 수 없는 크기 — 이상한 파일이 앱을 멈추지 않게).
const MAX_FILE_BYTES: u64 = 10 * 1024 * 1024;
/// 일치 앞뒤로 보여 줄 글자 수.
const CONTEXT_CHARS: usize = 40;
/// 질의가 이보다 길면 일치할 수 없다고 보고 빈 결과를 돌려준다.
const MAX_QUERY_CHARS: usize = 200;

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct SearchHit {
    pub path: String,
    pub title: String,
    pub snippet: String,
}

/// `doc` 안의 모든 `text`를 모은다. 블록이 끝날 때마다 줄바꿈을 넣어 서로 다른 문단이 이어 붙지 않게 하고,
/// 같은 문단 안의 굵게·기울임 조각은 이어 붙여 표시가 갈라진 낱말도 찾는다.
fn collect_text(v: &Value, out: &mut String) {
    let Some(obj) = v.as_object() else { return };
    let ty = obj.get("type").and_then(Value::as_str);
    if ty == Some("text") {
        if let Some(t) = obj.get("text").and_then(Value::as_str) {
            out.push_str(t);
        }
        return;
    }
    if let Some(children) = obj.get("content").and_then(Value::as_array) {
        for c in children {
            collect_text(c, out);
        }
    }
    if ty != Some("doc") && !out.ends_with('\n') {
        out.push('\n');
    }
}

/// 글자 수를 바꾸지 않는 소문자화(대소문자·줄바꿈 무시 비교용). 인덱스가 원문과 1:1로 맞는다.
fn fold(s: &str) -> Vec<char> {
    s.chars().map(|c| if c.is_whitespace() { ' ' } else { c.to_lowercase().next().unwrap_or(c) }).collect()
}

fn find(hay: &[char], needle: &[char]) -> Option<usize> {
    if needle.is_empty() || needle.len() > hay.len() {
        return None;
    }
    hay.windows(needle.len()).position(|w| w == needle)
}

fn snippet(text: &str, at: usize, len: usize) -> String {
    let chars: Vec<char> = text.chars().collect();
    let from = at.saturating_sub(CONTEXT_CHARS);
    let to = (at + len + CONTEXT_CHARS).min(chars.len());
    let body: String = chars[from..to].iter().map(|c| if c.is_whitespace() { ' ' } else { *c }).collect();
    format!("{}{}{}", if from > 0 { "…" } else { "" }, body.trim(), if to < chars.len() { "…" } else { "" })
}

fn walk(dir: &Path, rel: &str, needle: &[char], limit: usize, hits: &mut Vec<SearchHit>) {
    let Ok(rd) = fs::read_dir(dir) else { return };
    let mut entries: Vec<_> = rd.flatten().collect();
    entries.sort_by_key(|e| e.file_name().to_string_lossy().to_lowercase());
    for e in entries {
        if hits.len() >= limit {
            return;
        }
        let name = e.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') {
            continue; // 휴지통(.trash)과 임시 파일
        }
        let Ok(ty) = e.file_type() else { continue }; // 링크는 따라가지 않는다
        let child = if rel.is_empty() { name.clone() } else { format!("{rel}/{name}") };
        if ty.is_dir() {
            walk(&e.path(), &child, needle, limit, hits);
        } else if ty.is_file()
            && name.ends_with(EXT)
            && let Some(hit) = check_note(&e.path(), &child, &name[..name.len() - EXT.len()], needle)
        {
            hits.push(hit);
        }
    }
}

fn check_note(path: &Path, rel: &str, stem: &str, needle: &[char]) -> Option<SearchHit> {
    if fs::metadata(path).ok()?.len() > MAX_FILE_BYTES {
        return None;
    }
    let note: NoteFile = serde_json::from_slice(&fs::read(path).ok()?).ok()?; // 깨진 파일은 건너뛴다
    let mut text = String::new();
    collect_text(&note.doc, &mut text);
    let title = if note.title.trim().is_empty() { stem.to_string() } else { note.title.clone() };
    let in_body = find(&fold(&text), needle);
    let in_title = find(&fold(&title), needle).is_some() || find(&fold(stem), needle).is_some();
    match (in_body, in_title) {
        (Some(at), _) => Some(SearchHit { path: rel.into(), title, snippet: snippet(&text, at, needle.len()) }),
        (None, true) => Some(SearchHit { path: rel.into(), title, snippet: snippet(&text, 0, 0) }),
        (None, false) => None,
    }
}

pub fn search_notes(root: &Path, query: &str, limit: usize) -> Result<Vec<SearchHit>> {
    let q = query.trim();
    let mut hits = Vec::new();
    if q.is_empty() || q.chars().count() > MAX_QUERY_CHARS || limit == 0 {
        return Ok(hits);
    }
    walk(root, "", &fold(q), limit, &mut hits);
    Ok(hits)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn doc(texts: &[&str]) -> Value {
        json!({"type":"doc","content": texts.iter().map(|t| json!({"type":"paragraph","content":[{"type":"text","text":t}]})).collect::<Vec<_>>()})
    }
    fn put(root: &Path, rel: &str, title: &str, d: Value) {
        let p = root.join(rel);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, serde_json::to_vec(&json!({"version":1,"title":title,"updatedAt":"x","doc":d})).unwrap()).unwrap();
    }
    fn paths(h: &[SearchHit]) -> Vec<&str> {
        h.iter().map(|x| x.path.as_str()).collect()
    }

    #[test]
    fn finds_korean_text_and_shows_context() {
        let d = tempfile::tempdir().unwrap();
        put(d.path(), "회의.note.json", "회의", doc(&["오늘 안건은 예산 검토입니다"]));
        let h = search_notes(d.path(), "예산", 50).unwrap();
        assert_eq!(paths(&h), ["회의.note.json"]);
        assert!(h[0].snippet.contains("예산 검토"));
    }

    #[test]
    fn ignores_case() {
        let d = tempfile::tempdir().unwrap();
        put(d.path(), "a.note.json", "a", doc(&["Hello World"]));
        assert_eq!(search_notes(d.path(), "hELLO wOrLd", 50).unwrap().len(), 1);
    }

    #[test]
    fn finds_text_inside_table_cells_and_across_marks() {
        let d = tempfile::tempdir().unwrap();
        let table = json!({"type":"doc","content":[{"type":"table","content":[{"type":"tableRow","content":[
            {"type":"tableCell","content":[{"type":"paragraph","content":[{"type":"text","text":"안녕"},{"type":"text","text":"하세요","marks":[{"type":"bold"}]}]}]}]}]}]});
        put(d.path(), "표.note.json", "표", table);
        assert_eq!(search_notes(d.path(), "안녕하세요", 50).unwrap().len(), 1);
    }

    #[test]
    fn paragraphs_do_not_join_into_false_matches() {
        let d = tempfile::tempdir().unwrap();
        put(d.path(), "a.note.json", "a", doc(&["사과", "바나나"]));
        assert!(search_notes(d.path(), "사과바나나", 50).unwrap().is_empty());
        assert_eq!(search_notes(d.path(), "사과 바나나", 50).unwrap().len(), 1); // 줄바꿈은 공백으로 본다
    }

    #[test]
    fn matches_title_even_when_body_does_not() {
        let d = tempfile::tempdir().unwrap();
        put(d.path(), "x.note.json", "여행 계획", doc(&["본문은 다른 이야기"]));
        let h = search_notes(d.path(), "여행", 50).unwrap();
        assert_eq!(h.len(), 1);
        assert_eq!(h[0].title, "여행 계획");
    }

    #[test]
    fn skips_corrupt_files_and_returns_the_rest() {
        let d = tempfile::tempdir().unwrap();
        fs::write(d.path().join("깨짐.note.json"), "{ not json").unwrap();
        fs::write(d.path().join("빈.note.json"), "").unwrap();
        put(d.path(), "정상.note.json", "정상", doc(&["찾을 말"]));
        assert_eq!(paths(&search_notes(d.path(), "찾을", 50).unwrap()), ["정상.note.json"]);
    }

    #[test]
    fn excludes_trash_and_hidden_files() {
        let d = tempfile::tempdir().unwrap();
        put(d.path(), ".trash/1-1/item", "버림", doc(&["비밀 단어"]));
        put(d.path(), ".숨김.note.json", "숨김", doc(&["비밀 단어"]));
        put(d.path(), "폴더/.w1-1.tmp", "임시", doc(&["비밀 단어"]));
        assert!(search_notes(d.path(), "비밀", 50).unwrap().is_empty());
    }

    #[test]
    fn empty_or_blank_query_returns_nothing() {
        let d = tempfile::tempdir().unwrap();
        put(d.path(), "a.note.json", "a", doc(&["x"]));
        assert!(search_notes(d.path(), "", 50).unwrap().is_empty());
        assert!(search_notes(d.path(), "   ", 50).unwrap().is_empty());
    }

    #[test]
    fn limit_is_applied() {
        let d = tempfile::tempdir().unwrap();
        for i in 0..5 {
            put(d.path(), &format!("n{i}.note.json"), "n", doc(&["공통 단어"]));
        }
        assert_eq!(search_notes(d.path(), "공통", 3).unwrap().len(), 3);
    }

    #[test]
    fn finds_notes_in_nested_folders_with_slash_paths() {
        let d = tempfile::tempdir().unwrap();
        put(d.path(), "개인/일기/오늘.note.json", "오늘", doc(&["맑음"]));
        assert_eq!(paths(&search_notes(d.path(), "맑음", 50).unwrap()), ["개인/일기/오늘.note.json"]);
    }

    #[test]
    fn snippet_is_trimmed_around_the_match_with_ellipsis() {
        let d = tempfile::tempdir().unwrap();
        let long = format!("{}정답{}", "가".repeat(100), "나".repeat(100));
        put(d.path(), "a.note.json", "a", doc(&[&long]));
        let s = &search_notes(d.path(), "정답", 50).unwrap()[0].snippet;
        assert!(s.starts_with('…') && s.ends_with('…'));
        assert_eq!(s.chars().count(), 1 + 40 + 2 + 40 + 1);
    }

    #[test]
    fn oversized_query_returns_nothing_instead_of_scanning() {
        let d = tempfile::tempdir().unwrap();
        put(d.path(), "a.note.json", "a", doc(&["x"]));
        assert!(search_notes(d.path(), &"a".repeat(201), 50).unwrap().is_empty());
    }
}
