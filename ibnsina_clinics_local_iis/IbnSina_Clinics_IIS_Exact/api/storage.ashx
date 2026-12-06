<%@ WebHandler Language="C#" Class="StorageHandler" %>
using System;
using System.IO;
using System.Web;
using System.Text;
using System.Web.Script.Serialization;
using System.Collections.Generic;

public class StorageHandler : IHttpHandler {
    private static readonly object FileLock = new object();

    public void ProcessRequest(HttpContext context) {
        context.Response.ContentType = "application/json; charset=utf-8";
        context.Response.Cache.SetCacheability(HttpCacheability.NoCache);

        string dataDir = context.Server.MapPath("~/data");
        string backupDir = Path.Combine(dataDir, "backups");
        if (!Directory.Exists(dataDir)) Directory.CreateDirectory(dataDir);
        if (!Directory.Exists(backupDir)) Directory.CreateDirectory(backupDir);

        string action = (context.Request.QueryString["action"] ?? "").ToLower();

        try {
            lock (FileLock) {
                if (action == "get_settings") {
                    string settingsFile = Path.Combine(dataDir, "clinic_settings.json");
                    if (!File.Exists(settingsFile)) {
                        context.Response.Write("{\"data\":null}");
                        return;
                    }
                    string raw = File.ReadAllText(settingsFile, Encoding.UTF8);
                    context.Response.Write("{\"data\":" + (string.IsNullOrWhiteSpace(raw) ? "null" : raw) + "}");
                }
                else if (action == "upsert_settings") {
                    string body = ReadBody(context);
                    string settingsFile = Path.Combine(dataDir, "clinic_settings.json");
                    File.WriteAllText(settingsFile, body, Encoding.UTF8);
                    CreateAutoBackup(backupDir, "settings", body);
                    context.Response.Write("{\"ok\":true}");
                }
                else if (action == "get_bookings") {
                    string bookingsFile = Path.Combine(dataDir, "clinic_bookings.json");
                    var list = LoadBookings(bookingsFile);
                    string dayFilter = context.Request.QueryString["day"];
                    if (!string.IsNullOrEmpty(dayFilter)) {
                        list = list.FindAll(b => b.ContainsKey("appointment_day") && Convert.ToString(b["appointment_day"]) == dayFilter);
                    }
                    var ser = new JavaScriptSerializer();
                    context.Response.Write("{\"data\":" + ser.Serialize(list) + "}");
                }
                else if (action == "insert_booking") {
                    string body = ReadBody(context);
                    var ser = new JavaScriptSerializer();
                    var item = ser.Deserialize<Dictionary<string, object>>(body);
                    if (item == null) item = new Dictionary<string, object>();
                    item["id"] = Guid.NewGuid().ToString();
                    item["created_at"] = DateTime.UtcNow.ToString("o");
                    if (!item.ContainsKey("status") || item["status"] == null) item["status"] = "قيد الانتظار";

                    string bookingsFile = Path.Combine(dataDir, "clinic_bookings.json");
                    var list = LoadBookings(bookingsFile);
                    list.Insert(0, item);
                    string serialized = ser.Serialize(list);
                    File.WriteAllText(bookingsFile, serialized, Encoding.UTF8);
                    CreateAutoBackup(backupDir, "bookings", serialized);
                    context.Response.Write("{\"data\":[" + ser.Serialize(item) + "]}");
                }
                else if (action == "update_booking") {
                    string body = ReadBody(context);
                    var ser = new JavaScriptSerializer();
                    var req = ser.Deserialize<Dictionary<string, object>>(body);
                    string id = Convert.ToString(req["id"]);
                    bool requireNullLock = req.ContainsKey("require_null_lock") && Convert.ToBoolean(req["require_null_lock"]);
                    string reqLockedBy = req.ContainsKey("eq_locked_by") ? Convert.ToString(req["eq_locked_by"]) : null;
                    var updates = (Dictionary<string, object>)req["updates"];

                    string bookingsFile = Path.Combine(dataDir, "clinic_bookings.json");
                    var list = LoadBookings(bookingsFile);
                    var updated = new List<Dictionary<string, object>>();

                    foreach (var row in list) {
                        if (Convert.ToString(row["id"]) == id) {
                            string currentLock = row.ContainsKey("locked_by") && row["locked_by"] != null ? Convert.ToString(row["locked_by"]) : null;
                            if (requireNullLock && !string.IsNullOrEmpty(currentLock)) continue;
                            if (!string.IsNullOrEmpty(reqLockedBy) && currentLock != reqLockedBy) continue;

                            foreach (var kv in updates) {
                                row[kv.Key] = kv.Value;
                            }
                            updated.Add(row);
                        }
                    }

                    string serialized = ser.Serialize(list);
                    File.WriteAllText(bookingsFile, serialized, Encoding.UTF8);
                    CreateAutoBackup(backupDir, "bookings", serialized);
                    context.Response.Write("{\"data\":" + ser.Serialize(updated) + "}");
                }
                else if (action == "delete_all_bookings") {
                    string bookingsFile = Path.Combine(dataDir, "clinic_bookings.json");
                    if (File.Exists(bookingsFile)) {
                        string old = File.ReadAllText(bookingsFile, Encoding.UTF8);
                        CreateAutoBackup(backupDir, "midnight_purge_bookings", old);
                    }
                    File.WriteAllText(bookingsFile, "[]", Encoding.UTF8);
                    context.Response.Write("{\"ok\":true}");
                }
                else {
                    context.Response.StatusCode = 400;
                    context.Response.Write("{\"error\":\"Unknown action\"}");
                }
            }
        }
        catch (Exception ex) {
            context.Response.StatusCode = 500;
            var ser = new JavaScriptSerializer();
            context.Response.Write("{\"error\":" + ser.Serialize(ex.Message) + "}");
        }
    }

    private string ReadBody(HttpContext context) {
        using (var reader = new StreamReader(context.Request.InputStream, Encoding.UTF8)) {
            return reader.ReadToEnd();
        }
    }

    private List<Dictionary<string, object>> LoadBookings(string path) {
        if (!File.Exists(path)) return new List<Dictionary<string, object>>();
        string raw = File.ReadAllText(path, Encoding.UTF8);
        if (string.IsNullOrWhiteSpace(raw)) return new List<Dictionary<string, object>>();
        var ser = new JavaScriptSerializer();
        return ser.Deserialize<List<Dictionary<string, object>>>(raw) ?? new List<Dictionary<string, object>>();
    }

    private void CreateAutoBackup(string backupDir, string prefix, string content) {
        try {
            string stamp = DateTime.Now.ToString("yyyy-MM-dd");
            string dailyBackup = Path.Combine(backupDir, prefix + "_" + stamp + ".json");
            File.WriteAllText(dailyBackup, content, Encoding.UTF8);
        } catch { }
    }

    public bool IsReusable { get { return false; } }
}
