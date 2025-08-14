# app.py — complete, fixed to match frontend expectations (supports multi-file upload 'file' or 'files',
# returns {"files": [...]} on upload, and returns {"questions": [...]} for quiz/generate endpoints)
import os
import uuid
import random
import time
import re
from datetime import datetime
from typing import List, Dict, Any

from dotenv import load_dotenv
load_dotenv()

from flask import Flask, request, jsonify, send_from_directory, Response
from flask_cors import CORS

# Optional PDF extraction
try:
    from pdfminer.high_level import extract_text as pdf_extract_text
except Exception:
    pdf_extract_text = None

import requests

# ----- Config -----
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
UPLOAD_DIR = os.path.join(BASE_DIR, os.getenv("UPLOAD_FOLDER", "uploads"))
STATIC_DIR = BASE_DIR

# Ensure uploads exists (safe)
if os.path.exists(UPLOAD_DIR):
    if not os.path.isdir(UPLOAD_DIR):
        try:
            os.rename(UPLOAD_DIR, UPLOAD_DIR + "_old")
        except Exception:
            os.rename(UPLOAD_DIR, UPLOAD_DIR + "_old_" + uuid.uuid4().hex[:6])
        os.makedirs(UPLOAD_DIR, exist_ok=True)
else:
    os.makedirs(UPLOAD_DIR, exist_ok=True)

app = Flask(__name__, static_folder=STATIC_DIR)
CORS(app, resources={r"/*": {"origins": "*"}})

# In-memory stores
DOCUMENTS: Dict[str, Dict[str, Any]] = {}
SESSIONS: Dict[str, Any] = {}

# Hugging Face config (optional)
HUGGINGFACE_API_KEY = os.getenv("HUGGINGFACE_API_KEY")
if HUGGINGFACE_API_KEY:
    print("✅ Hugging Face API key loaded (present).")
else:
    print("⚠️ Hugging Face API key not found — running in local-fallback mode.")

HF_QUESTION_GENERATION_API = "https://api-inference.huggingface.co/models/valhalla/t5-small-qg-hl"
HF_QUESTION_ANSWERING_API = "https://api-inference.huggingface.co/models/deepset/roberta-base-squad2"
HF_TEXT_CLASSIFICATION_API = "https://api-inference.huggingface.co/models/facebook/bart-large-mnli"
HF_SUMMARIZATION_API = "https://api-inference.huggingface.co/models/facebook/bart-large-cnn"

# ----- Helpers -----
def allowed_file_ext(filename: str) -> bool:
    return '.' in filename and filename.rsplit('.', 1)[1].lower() in {"pdf", "txt"}

def extract_text(file_path: str) -> str:
    ext = file_path.rsplit('.', 1)[-1].lower()
    if ext == "txt":
        try:
            with open(file_path, "r", encoding="utf-8", errors="ignore") as f:
                return f.read()
        except Exception:
            return ""
    if ext == "pdf" and pdf_extract_text is not None:
        try:
            return pdf_extract_text(file_path)
        except Exception:
            pass
    # fallback: read bytes and try decode
    try:
        with open(file_path, "rb") as f:
            data = f.read()
        return data.decode("utf-8", errors="ignore")
    except Exception:
        return ""

def split_sentences(text: str) -> List[str]:
    raw = re.split(r'(?<=[.!?])\s+', (text or "").strip())
    return [s.strip() for s in raw if re.search(r'[A-Za-z]', s)]

def chunk(text: str, max_chars: int = 1000) -> List[str]:
    chunks, buf = [], []
    total = 0
    for sent in split_sentences(text):
        if total + len(sent) + 1 > max_chars and buf:
            chunks.append(' '.join(buf))
            buf, total = [], 0
        buf.append(sent)
        total += len(sent) + 1
    if buf:
        chunks.append(' '.join(buf))
    return chunks

def naive_keywords(text: str, k: int = 8) -> List[str]:
    words = re.findall(r"[A-Za-z]{4,}", (text or "").lower())
    stop = {
        "this","that","with","from","your","have","will","they","them","were","there",
        "about","into","between","their","which","would","these","those","been","because",
        "also","over","under","after","before","while","where","when"
    }
    freq = {}
    for w in words:
        if w in stop: continue
        freq[w] = freq.get(w, 0) + 1
    top = sorted(freq.items(), key=lambda x: x[1], reverse=True)[:k]
    return [w for w,_ in top]

def make_questions(text: str, n: int = 8) -> List[str]:
    sents = split_sentences(text)[:50]
    qs = []
    for s in sents:
        cleaned = re.sub(r'\s+', ' ', s).strip()
        if len(cleaned) < 15:
            continue
        qs.append(f"What is the main idea of: \"{cleaned}\"?")
        if len(qs) >= n:
            break
    while len(qs) < n and sents:
        pick = random.choice(sents)
        cleaned_pick = re.sub(r"\s+", " ", pick)
        qs.append(f"Explain the significance of: \"{cleaned_pick}\".")
    return qs[:n]

def relevance(a: str, b: str) -> float:
    a_set = set(re.findall(r"[A-Za-z]{4,}", (a or "").lower()))
    b_set = set(re.findall(r"[A-Za-z]{4,}", (b or "").lower()))
    if not a_set or not b_set: return 0.0
    return len(a_set & b_set) / max(1, len(a_set | b_set))

def call_huggingface_api(api_url: str, payload: dict, retries: int = 2, timeout: int = 30):
    if not HUGGINGFACE_API_KEY:
        return None
    headers = {"Authorization": f"Bearer {HUGGINGFACE_API_KEY}"}
    for attempt in range(retries):
        try:
            resp = requests.post(api_url, headers=headers, json=payload, timeout=timeout)
            if resp.status_code == 200:
                try:
                    return resp.json()
                except Exception:
                    return resp.text
            elif resp.status_code == 503:
                time.sleep(2 + attempt * 3)
                continue
            else:
                print(f"[HF] API {api_url} returned {resp.status_code}: {resp.text[:400]}")
                return None
        except Exception as e:
            print(f"[HF] Request error (attempt {attempt+1}): {e}")
            time.sleep(1)
            continue
    return None

# ---- Static serving + diagnostics ----
def _list_static_dir():
    try:
        return os.listdir(STATIC_DIR)
    except Exception as e:
        return [f"error_listing_dir: {e}"]

@app.route("/")
def serve_index():
    files = _list_static_dir()
    print("STATIC_DIR contents:", files[:40])
    candidates = ["index.html", "index_fixed.html", "index_original.html", "index_old.html"]
    for name in candidates:
        path = os.path.join(STATIC_DIR, name)
        if os.path.isfile(path):
            print(f"Serving {name}")
            return send_from_directory(STATIC_DIR, name)
    body = "<h2>Index file not found</h2>"
    body += "<p>Files in project root:</p><pre>{}</pre>".format("\n".join(files))
    body += "<p>Place your index.html in the same folder as app.py.</p>"
    return Response(body, status=404, mimetype="text/html")

@app.route("/<path:filename>")
def serve_static_file(filename):
    path = os.path.join(STATIC_DIR, filename)
    if os.path.isfile(path):
        print(f"Serving static file: {filename}")
        return send_from_directory(STATIC_DIR, filename)
    print(f"Static file not found: {filename}; STATIC_DIR contents: {_list_static_dir()[:40]}")
    return Response(f"File not found: {filename}", status=404, mimetype="text/plain")

# ----- API: upload (accepts file OR files multipart entries) -----
@app.route("/upload", methods=["POST"])
def upload_files():
    """
    Accepts:
      - single file field named 'file' (multipart/form-data)
      - multiple file fields named 'file' (multipart) OR 'files'
    Returns:
      JSON: { "files": [ {id, filename, size, topics} ] }
    """
    try:
        print("=== /upload called ===")
        print("Request headers:", {k: v for k, v in request.headers.items() if k.lower().startswith(("content-type","user-agent"))})
        print("Form keys:", list(request.form.keys()))
        print("Files keys:", list(request.files.keys()))

        # Collect FileStorage objects from request.files for keys 'file' or 'files' or any file key
        file_objs = []
        # First, exact keys we expect
        for key in ("file", "files"):
            if key in request.files:
                # request.files.getlist handles multiple entries with same key
                file_objs.extend(request.files.getlist(key))
        # Also include all other files just in case
        if not file_objs:
            # gather any files present
            for key in request.files:
                file_objs.extend(request.files.getlist(key))
        if not file_objs:
            print("Upload error: no file part found in request.files")
            return jsonify({"error": "No file part in request. Make sure the form field is named 'file' or 'files' and that you're sending multipart/form-data."}), 400

        saved_files = []
        for f in file_objs:
            if not f or not getattr(f, "filename", ""):
                continue
            filename = f.filename
            ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
            if ext not in {"pdf", "txt"}:
                # skip unsupported files but keep going with others
                print(f"Skipping unsupported file type: {filename}")
                continue
            doc_id = f"doc_{uuid.uuid4().hex[:8]}"
            save_name = f"{doc_id}.{ext}"
            save_path = os.path.join(UPLOAD_DIR, save_name)
            try:
                f.save(save_path)
            except Exception as e:
                print("Error saving file:", e)
                return jsonify({"error": f"Failed to save file: {e}"}), 500

            try:
                size = os.path.getsize(save_path)
            except Exception:
                size = None

            text = extract_text(save_path)
            sections = chunk(text, 1200)
            topics = naive_keywords(text, 6)

            DOCUMENTS[doc_id] = {
                "id": doc_id,
                "filename": filename,
                "path": save_path,
                "text": text,
                "sections": sections,
                "topics": topics,
                "uploaded_at": datetime.utcnow().isoformat() + "Z"
            }

            saved_files.append({
                "id": doc_id,
                "filename": filename,
                "size": size,
                "topics": topics
            })

        if not saved_files:
            return jsonify({"error": "No supported files were uploaded (only .pdf and .txt allowed)."}), 400

        # Return array as frontend expects
        return jsonify({"files": saved_files})
    except Exception as e:
        print("Unexpected upload exception:", e)
        return jsonify({"error": f"Unexpected server error: {e}"}), 500

# ----- generate questions -----
@app.route("/generate_questions", methods=["POST"])
def generate_questions_route():
    data = request.get_json(force=True)
    doc_ids = data.get('doc_ids', []) or []
    if isinstance(doc_ids, str): doc_ids = [doc_ids]
    if not doc_ids:
        return jsonify({"error": "No documents provided"}), 400
    combined = " ".join(DOCUMENTS.get(i, {}).get("text", "") for i in doc_ids)
    payload = {"inputs": combined[:4000]}
    hf_res = call_huggingface_api(HF_QUESTION_GENERATION_API, payload)
    if hf_res and isinstance(hf_res, list) and len(hf_res) > 0:
        generated = hf_res[0].get('generated_text') if isinstance(hf_res[0], dict) else None
        if generated:
            qs = re.findall(r'([A-Z][^?!.]{10,}[\?])', generated)
            if not qs:
                qs = [line.strip() for line in generated.splitlines() if len(line.strip()) > 10]
            if qs:
                return jsonify({"questions": qs[:10], "total": len(qs)})
    qs = make_questions(combined, n=10)
    return jsonify({"questions": qs, "total": len(qs)})

# ----- answer question -----
@app.route("/answer_question", methods=["POST"])
def answer_question_endpoint():
    try:
        data = request.get_json(force=True)
    except Exception:
        return jsonify({"error": "Invalid JSON payload"}), 400

    question = (data.get("question") or "").strip()
    doc_ids = data.get("doc_ids") or []
    filenames = data.get("filenames") or []
    if isinstance(doc_ids, str): doc_ids = [doc_ids]
    if isinstance(filenames, str): filenames = [filenames]

    # Map filenames to doc_ids if necessary
    if not doc_ids and filenames:
        resolved = []
        for fname in filenames:
            for d_id, d in DOCUMENTS.items():
                if d.get("filename") == fname or (d.get("path") and os.path.basename(d.get("path")) == fname):
                    resolved.append(d_id)
        doc_ids = resolved

    if not question:
        return jsonify({"error": "Question is required"}), 400
    if not doc_ids:
        return jsonify({"error": "No documents provided (doc_ids or filenames)."}), 400

    combined_sections = []
    for doc_id in doc_ids:
        doc = DOCUMENTS.get(doc_id)
        if doc:
            for s in doc.get("sections", []):
                combined_sections.append({"doc_id": doc_id, "text": s})
    if not combined_sections:
        return jsonify({"error": "No sections found for provided documents"}), 400

    context = " ".join(s["text"] for s in combined_sections)
    if len(context) > 3000:
        context = context[:3000]

    payload = {"inputs": {"question": question, "context": context}}
    hf_res = None
    try:
        hf_res = call_huggingface_api(HF_QUESTION_ANSWERING_API, payload)
    except Exception as e:
        print("HF call exception:", e)
        hf_res = None

    if hf_res:
        if isinstance(hf_res, dict) and "answer" in hf_res:
            return jsonify({
                "question": question,
                "answer": hf_res.get("answer", ""),
                "confidence": hf_res.get("score", 0.5),
                "relevant_sections": [{"section_id": i, "text": s["text"], "relevance": relevance(question, s["text"])} for i, s in enumerate(combined_sections[:3])]
            })
        if isinstance(hf_res, list) and len(hf_res) > 0:
            first = hf_res[0]
            if isinstance(first, dict):
                for key in ("answer", "generated_text", "summary", "label"):
                    if key in first:
                        return jsonify({
                            "question": question,
                            "answer": first.get(key, ""),
                            "confidence": float(first.get("score", 0.5)) if isinstance(first.get("score", None), (int,float)) else 0.5,
                            "relevant_sections": [{"section_id": i, "text": s["text"], "relevance": relevance(question, s["text"])} for i, s in enumerate(combined_sections[:3])]
                        })
            else:
                return jsonify({
                    "question": question,
                    "answer": str(first),
                    "confidence": 0.5,
                    "relevant_sections": [{"section_id": i, "text": s["text"], "relevance": relevance(question, s["text"])} for i, s in enumerate(combined_sections[:3])]
                })
        print("HF returned unexpected shape, falling back to local")

    scored = []
    for idx, s in enumerate(combined_sections):
        r = relevance(question, s["text"])
        scored.append({"section_id": idx, "text": s["text"], "relevance": r})
    scored = sorted(scored, key=lambda x: x["relevance"], reverse=True)[:3]

    if scored and any(s["relevance"] > 0 for s in scored):
        answer_text = " ".join(s["text"] for s in scored)
        confidence = min(0.95, max(0.2, sum(s["relevance"] for s in scored) / 3.0 + 0.2))
    else:
        answer_text = "I couldn't find a direct answer in the uploaded documents. Try rephrasing the question or upload more documents."
        confidence = 0.25

    answer_text = re.sub(r"\s+", " ", answer_text).strip()[:1800]

    return jsonify({
        "question": question,
        "answer": answer_text,
        "confidence": confidence,
        "relevant_sections": scored
    })

# ----- debate -----
@app.route("/start_debate", methods=["POST"])
def start_debate():
    data = request.get_json(force=True)
    doc_ids = data.get("doc_ids", []) or []
    if isinstance(doc_ids, str): doc_ids = [doc_ids]
    if not doc_ids:
        return jsonify({"error": "doc_ids required"}), 400
    combined = " ".join(DOCUMENTS.get(i, {}).get("text", "") for i in doc_ids)
    topic_words = naive_keywords(combined, 5)
    topic = (" vs. ").join(topic_words[:2]) if len(topic_words) >= 2 else (topic_words[0] if topic_words else "General Debate")
    questions = [f"Argue for or against the importance of '{tw}' in this document." for tw in topic_words]
    if not questions:
        questions = ["Present the strongest argument from the documents."]
    return jsonify({"topic": topic, "questions": questions[:6]})

# ----- quiz (returns questions) -----
@app.route("/start_quiz", methods=["POST"])
def start_quiz():
    data = request.get_json(force=True)
    doc_ids = data.get("doc_ids", []) or []
    if isinstance(doc_ids, str): doc_ids = [doc_ids]
    if not doc_ids:
        return jsonify({"error": "doc_ids required"}), 400
    combined = " ".join(DOCUMENTS.get(i, {}).get("text", "") for i in doc_ids)
    sents = split_sentences(combined)[:40]
    quiz = []
    for s in sents[:6]:
        correct = re.sub(r'\s+', ' ', s).strip()
        wrong1 = (correct[: max(10, len(correct)//3)] + "...") if correct else "Incorrect option"
        wrong2 = "None of the above"
        options = [correct, wrong1, wrong2]
        random.shuffle(options)
        correct_index = options.index(correct) if correct in options else 0
        quiz.append({"question": "What does this sentence state?", "options": options, "correct": correct_index})
    if not quiz:
        quiz = [{"question": "Which option is most accurate?", "options": ["Option A", "Option B", "Option C"], "correct": 0}]
    # NOTE: return key "questions" to match frontend expectation
    return jsonify({"questions": quiz})

# ----- summary and export endpoints -----
@app.route("/get_document_summary", methods=["POST"])
def get_document_summary():
    data = request.get_json(force=True)
    doc_ids = data.get("doc_ids", []) or []
    if isinstance(doc_ids, str): doc_ids = [doc_ids]
    if not doc_ids:
        return jsonify({"error": "doc_ids required"}), 400
    docs = [DOCUMENTS.get(i) for i in doc_ids if i in DOCUMENTS]
    combined = " ".join(d["text"] for d in docs if d)
    topics = list({t for d in docs for t in d.get("topics", [])})
    summary = " ".join(split_sentences(combined)[:5])
    keywords = naive_keywords(combined, 10)
    return jsonify({"summary": summary[:2000], "keywords": keywords, "topics": topics})

@app.route("/export_session", methods=["POST"])
def export_session():
    data = request.get_json(force=True)
    doc_ids = data.get("doc_ids", []) or []
    qa_history = data.get("qa_history", []) or []
    payload = {
        "exported_at": datetime.utcnow().isoformat() + "Z",
        "documents": [DOCUMENTS.get(i) for i in doc_ids if i in DOCUMENTS],
        "qa_history": qa_history,
        "stats": {"num_docs": len(doc_ids), "num_qas": len(qa_history)}
    }
    return jsonify(payload)

# ----- Run app -----
if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5000"))
    print(f"Serving on http://127.0.0.1:{port}  (uploads: {UPLOAD_DIR})")
    app.run(host="0.0.0.0", port=port, debug=True)
