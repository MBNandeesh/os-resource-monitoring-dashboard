"""OS Resource Monitoring Dashboard - Flask entry point."""

from __future__ import annotations

import os

from flask import Flask, jsonify, render_template

from monitor import SystemMonitor

app = Flask(__name__)
monitor = SystemMonitor()


@app.route("/")
def index():
    """Serve the dashboard page."""
    return render_template("index.html")


@app.route("/api/metrics")
def metrics():
    """Return a live snapshot of the machine's resource usage."""
    response = jsonify(monitor.collect())
    response.headers["Cache-Control"] = "no-store"
    return response


@app.errorhandler(404)
def not_found(_error):
    return jsonify({"error": "Not found"}), 404


@app.errorhandler(500)
def server_error(_error):
    return jsonify({"error": "Internal server error"}), 500


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5000"))
    app.run(host="127.0.0.1", port=port, debug=False, threaded=True)
