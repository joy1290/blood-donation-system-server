import express from "express";
import cors from "cors";
import "dotenv/config";
import SSLCommerzPayment from "sslcommerz-lts";
import { randomUUID } from "node:crypto";

import { MongoClient, ObjectId } from "mongodb";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

import { toNodeHandler, fromNodeHeaders } from "better-auth/node";
import { auth } from "./auth.js";

const app = express();

const corsOptions = {
  origin: [
    "http://localhost:3000",
    "https://blood-donation-system-client.vercel.app",
  ],
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
  credentials: true,
};

app.use(cors(corsOptions));

// Explicitly handle Better Auth preflight requests
app.options(/^\/api\/auth(\/.*)?$/, cors(corsOptions));

// Better Auth handler must come before express.json()
app.all(/^\/api\/auth(\/.*)?$/, toNodeHandler(auth));

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const client = new MongoClient(process.env.MONGODB_URI);

// ================= DATABASE =================

async function startServer() {
  try {
    await client.connect();

    const { GoogleGenAI } = await import("@google/genai");

    const ai = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
    });

    const db = client.db(process.env.DB_NAME);
    app.locals.db = db;

    console.log("MongoDB Connected Successfully!");

    // ================= HOME =================

    app.get("/", (req, res) => {
      res.send("Blood Donation System Server is running!");
    });

    // ================= BETTER AUTH MIDDLEWARE =================

    async function requireAuth(req, res, next) {
      try {
        const session = await auth.api.getSession({
          headers: fromNodeHeaders(req.headers),
        });

        if (!session || !session.user) {
          return res.status(401).json({
            success: false,
            message: "Unauthorized. Please login first.",
          });
        }

        const authUserId = session.user.id;

        if (!ObjectId.isValid(authUserId)) {
          return res.status(403).json({
            success: false,
            message: "User profile not found.",
          });
        }

        const user = await db.collection("users").findOne({
          _id: new ObjectId(authUserId),
        });

        if (!user) {
          return res.status(403).json({
            success: false,
            message: "User profile not found.",
          });
        }

        if (user.status !== "active") {
          return res.status(403).json({
            success: false,
            message: "Your account is not active.",
          });
        }

        req.user = {
          id: user._id.toString(),
          name: user.name,
          email: user.email,
          role: user.role,
          bloodGroup: user.bloodGroup,
          district: user.district,
          upazila: user.upazila,
        };

        next();
      } catch (error) {
        console.error("Better Auth session error:", error);

        return res.status(500).json({
          success: false,
          message: "Authentication failed.",
        });
      }
    }

// ================= GET LOGGED-IN USER =================

app.get("/api/users/me", requireAuth, async (req, res) => {
  try {
    return res.status(200).json({
      success: true,
      user: req.user,
    });
  } catch (error) {
    console.error("Get Current User Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch user profile.",
    });
  }
});


 // ================= PUBLIC DONOR SEARCH =================

app.get("/api/donors", async (req, res) => {
  try {
    const { bloodGroup, district, upazila } = req.query;

    const filter = {
      role: "donor",
      status: "active",
    };

    if (bloodGroup) {
      filter.bloodGroup = bloodGroup;
    }

    if (district) {
      filter.district = {
        $regex: String(district).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
        $options: "i",
      };
    }

    if (upazila) {
      filter.upazila = {
        $regex: String(upazila).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
        $options: "i",
      };
    }

    const donors = await db
      .collection("users")
      .find(filter)
      .project({
        _id: 1,
        name: 1,
        avatar: 1,
        bloodGroup: 1,
        district: 1,
        upazila: 1,
      })
      .sort({ createdAt: -1 })
      .toArray();

    return res.status(200).json({
      success: true,
      total: donors.length,
      donors,
    });
  } catch (error) {
    console.error("Public Donor Search Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to search donors.",
    });
  }
});


    // ================= REGISTER =================

   
app.post("/api/register", async (req, res) => {
  try {
    const {
      name,
      email,
      password,
      avatar = "",
      bloodGroup,
      district,
      upazila,
    } = req.body;

    // Validate required fields
    if (
      !name ||
      !email ||
      !password ||
      !bloodGroup ||
      !district ||
      !upazila
    ) {
      return res.status(400).json({
        success: false,
        message: "All fields are required.",
      });
    }

    const normalizedEmail = email.trim().toLowerCase();

    // Check existing legacy profile
    const existingUser = await db.collection("users").findOne({
      email: normalizedEmail,
    });

    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: "Email already registered.",
      });
    }

    // Create Better Auth account
    const result = await auth.api.signUpEmail({
      body: {
        name: name.trim(),
        email: normalizedEmail,
        password,
      },
    });

    const authUser = result.user;

    // Sync legacy profile
    await db.collection("users").insertOne({
      _id: new ObjectId(authUser.id),
      name: name.trim(),
      email: normalizedEmail,
      avatar,
      bloodGroup,
      district,
      upazila,
      role: "donor",
      status: "active",
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    return res.status(201).json({
      success: true,
      message: "Registration successful. Please login.",
      user: {
        id: authUser.id,
        name: authUser.name,
        email: authUser.email,
        bloodGroup,
        district,
        upazila,
        role: "donor",
      },
    });
  } catch (error) {
    console.error("Register Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Registration failed.",
    });
  }
});


    // ================= LOGIN =================

    app.post("/api/auth/login", async (req, res) => {
      try {
        const { email, password } = req.body;

        if (!email || !password) {
          return res.status(400).json({
            message: "Email and password are required",
          });
        }

        const usersCollection = db.collection("users");

        const user = await usersCollection.findOne({
          email: email.toLowerCase().trim(),
        });

        if (!user) {
          return res.status(401).json({
            message: "Invalid email or password",
          });
        }

        const isPasswordValid = await bcrypt.compare(
          password,
          user.password
        );

        if (!isPasswordValid) {
          return res.status(401).json({
            message: "Invalid email or password",
          });
        }

        if (user.status !== "active") {
          return res.status(403).json({
            message: "Your account is not active",
          });
        }

        const token = jwt.sign(
          {
            id: user._id.toString(),
            email: user.email,
            role: user.role,
          },
          process.env.JWT_SECRET,
          {
            expiresIn: "7d",
          }
        );

        res.status(200).json({
          message: "Login successful",
          token,
          user: {
            id: user._id.toString(),
            name: user.name,
            email: user.email,
            role: user.role,
            bloodGroup: user.bloodGroup,
          },
        });
      } catch (error) {
        console.error("Login Error:", error);

        res.status(500).json({
          message: "Login failed",
        });
      }
    });

    // ================= CREATE DONATION REQUEST =================

    app.post("/api/requests", requireAuth, async (req, res) => {
      try {
        const {
          recipientName,
          bloodGroup,
          district,
          upazila,
          hospital,
          address,
          donationDate,
          donationTime,
          contactNumber,
          message,
        } = req.body;

        if (
          !recipientName ||
          !bloodGroup ||
          !district ||
          !upazila ||
          !hospital ||
          !address ||
          !donationDate ||
          !donationTime ||
          !contactNumber
        ) {
          return res.status(400).json({
            message: "Please fill in all required fields",
          });
        }

        const newRequest = {
          requesterId: req.user.id,
          requesterEmail: req.user.email,

          recipientName,
          bloodGroup,
          district,
          upazila,
          hospital,
          address,
          donationDate,
          donationTime,
          contactNumber,
          message: message || "",

          status: "pending",
          donorId: null,
          donorEmail: null,
          donationAcceptedAt: null,

          createdAt: new Date(),
        };

        const requestsCollection =
          db.collection("donationRequests");

        const result = await requestsCollection.insertOne(
          newRequest
        );

        return res.status(201).json({
          message: "Blood donation request created successfully",
          requestId: result.insertedId,
        });
      } catch (error) {
        console.error("Create Request Error:", error);

        return res.status(500).json({
          message: "Failed to create blood donation request",
        });
      }
    });
        // ================= MY REQUESTS =================

    app.get(
      "/api/requests/my-requests",
      requireAuth,
      async (req, res) => {
        try {
          const requestsCollection =
            db.collection("donationRequests");

          const requests = await requestsCollection
            .find({
              requesterId: req.user.id,
            })
            .sort({
              createdAt: -1,
            })
            .toArray();

          return res.status(200).json(requests);
        } catch (error) {
          console.error("Fetch My Requests Error:", error);

          return res.status(500).json({
            message: "Failed to fetch requests",
          });
        }
      }
    );

    // ================= PUBLIC REQUESTS =================

    app.get("/api/requests", async (req, res) => {
      try {
        const { bloodGroup, district, upazila } = req.query;

        const filter = {
          status: "pending",
        };

        if (bloodGroup) {
          filter.bloodGroup = bloodGroup;
        }

        if (district) {
          filter.district = {
            $regex: district,
            $options: "i",
          };
        }

        if (upazila) {
          filter.upazila = {
            $regex: upazila,
            $options: "i",
          };
        }

        const requestsCollection =
          db.collection("donationRequests");

        const requests = await requestsCollection
          .find(filter)
          .sort({
            createdAt: -1,
          })
          .toArray();

        return res.status(200).json(requests);
      } catch (error) {
        console.error("Public Requests Error:", error);

        return res.status(500).json({
          message: "Failed to fetch blood requests",
        });
      }
    });

    // ================= ACCEPT DONATION =================

    app.post(
      "/api/requests/:id/donate",
      requireAuth,
      async (req, res) => {
        try {
          if (req.user.role !== "donor") {
            return res.status(403).json({
              message: "Only donors can accept donation requests",
            });
          }

          const { id } = req.params;

          if (!ObjectId.isValid(id)) {
            return res.status(400).json({
              message: "Invalid request ID",
            });
          }

          const requestsCollection =
            db.collection("donationRequests");

          const request = await requestsCollection.findOne({
            _id: new ObjectId(id),
          });

          if (!request) {
            return res.status(404).json({
              message: "Donation request not found",
            });
          }

          if (request.requesterId === req.user.id) {
            return res.status(403).json({
              message: "You cannot accept your own request",
            });
          }

          if (request.status !== "pending") {
            return res.status(409).json({
              message: "Request is unavailable or already accepted",
            });
          }

          const result = await requestsCollection.updateOne(
            {
              _id: new ObjectId(id),
              status: "pending",
              requesterId: {
                $ne: req.user.id,
              },
            },
            {
              $set: {
                status: "inprogress",
                donorId: req.user.id,
                donorEmail: req.user.email,
                donationAcceptedAt: new Date(),
              },
            }
          );

          if (result.modifiedCount === 0) {
            return res.status(409).json({
              message: "Another donor has already accepted this request",
            });
          }

          return res.status(200).json({
            message: "Donation accepted successfully!",
          });
        } catch (error) {
          console.error("Donation Accept Error:", error);

          return res.status(500).json({
            message: "Failed to accept donation request",
          });
        }
      }
    );

    // ================= ADMIN MIDDLEWARE =================

    function verifyAdmin(req, res, next) {
      if (req.user.role !== "admin") {
        return res.status(403).json({
          message: "Admin access required",
        });
      }

      next();
    }

    // ================= ADMIN: GET USERS =================

    app.get(
      "/api/admin/users",
      requireAuth,
      verifyAdmin,
      async (req, res) => {
        try {
          const users = await db
            .collection("users")
            .find({})
            .project({
              password: 0,
            })
            .sort({
              createdAt: -1,
            })
            .toArray();

          return res.status(200).json(users);
        } catch (error) {
          console.error("Admin Fetch Users Error:", error);

          return res.status(500).json({
            message: "Failed to fetch users",
          });
        }
      }
    );

    // ================= ADMIN: UPDATE USER =================

    app.patch(
      "/api/admin/users/:id",
      requireAuth,
      verifyAdmin,
      async (req, res) => {
        try {
          const { id } = req.params;
          const { role, status } = req.body;

          if (!ObjectId.isValid(id)) {
            return res.status(400).json({
              message: "Invalid user ID",
            });
          }

          const updateFields = {};

          if (role && ["admin", "donor", "volunteer"].includes(role)) {
            updateFields.role = role;
          }

          if (status && ["active", "blocked"].includes(status)) {
            updateFields.status = status;
          }

          if (Object.keys(updateFields).length === 0) {
            return res.status(400).json({
              message: "No valid fields to update",
            });
          }

          const result = await db.collection("users").updateOne(
            {
              _id: new ObjectId(id),
            },
            {
              $set: updateFields,
            }
          );

          if (result.matchedCount === 0) {
            return res.status(404).json({
              message: "User not found",
            });
          }

          return res.status(200).json({
            message: "User updated successfully",
          });
        } catch (error) {
          console.error("Admin Update User Error:", error);

          return res.status(500).json({
            message: "Failed to update user",
          });
        }
      }
    );
    
 // ================= MY DONATIONS =================

// ================= MY DONATIONS =================

app.get(
  "/api/requests/my-donations",
  requireAuth,
  async (req, res) => {
    try {
      const requestsCollection =
        db.collection("donationRequests");

      const donations = await requestsCollection
        .find({
          donorId: req.user.id,
        })
        .sort({
          donationAcceptedAt: -1,
        })
        .toArray();

      return res.status(200).json({
        success: true,
        donations,
      });
    } catch (error) {
      console.error("Fetch My Donations Error:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to fetch your donations",
      });
    }
  }
);


// ================= ADMIN: ALL DONATION REQUESTS =================

app.get(
  "/api/admin/requests",
  requireAuth,
  verifyAdmin,
  async (req, res) => {
    try {
      const requests = await db
        .collection("donationRequests")
        .find({})
        .sort({ createdAt: -1 })
        .toArray();

      res.status(200).json(requests);
    } catch (error) {
      console.error("Admin Fetch Requests Error:", error);

      res.status(500).json({
        message: "Failed to fetch donation requests",
      });
    }
  }
);

// ================= ADMIN: UPDATE REQUEST STATUS =================

// ================= ADMIN: UPDATE DONATION REQUEST =================

app.patch(
  "/api/admin/requests/:id",
  requireAuth,
  verifyAdmin,
  async (req, res) => {
    try {
      const { id } = req.params;

      const {
        recipientName,
        bloodGroup,
        district,
        upazila,
        hospital,
        donationDate,
        donationTime,
        status,
      } = req.body;

      const allowedStatuses = [
        "pending",
        "inprogress",
        "completed",
        "cancelled",
      ];

      const allowedBloodGroups = [
        "A+",
        "A-",
        "B+",
        "B-",
        "AB+",
        "AB-",
        "O+",
        "O-",
      ];

      if (!ObjectId.isValid(id)) {
        return res.status(400).json({
          message: "Invalid request ID",
        });
      }

      if (
        !recipientName?.trim() ||
        !bloodGroup ||
        !district?.trim() ||
        !upazila?.trim() ||
        !hospital?.trim() ||
        !donationDate ||
        !donationTime ||
        !status
      ) {
        return res.status(400).json({
          message: "All donation request fields are required",
        });
      }

      if (!allowedBloodGroups.includes(bloodGroup)) {
        return res.status(400).json({
          message: "Invalid blood group",
        });
      }

      if (!allowedStatuses.includes(status)) {
        return res.status(400).json({
          message: "Invalid request status",
        });
      }

      const result = await db
        .collection("donationRequests")
        .updateOne(
          { _id: new ObjectId(id) },
          {
            $set: {
              recipientName: recipientName.trim(),
              bloodGroup,
              district: district.trim(),
              upazila: upazila.trim(),
              hospital: hospital.trim(),
              donationDate,
              donationTime,
              status,
              updatedAt: new Date(),
            },
          }
        );

      if (result.matchedCount === 0) {
        return res.status(404).json({
          message: "Donation request not found",
        });
      }

      res.status(200).json({
        success: true,
        message: "Donation request updated successfully",
      });
    } catch (error) {
      console.error("Admin Edit Request Error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to update donation request",
      });
    }
  }
);

// ================= ADMIN: DELETE REQUEST =================

app.delete(
  "/api/admin/requests/:id",
  requireAuth,
  verifyAdmin,
  async (req, res) => {
    try {
      const { id } = req.params;

      if (!ObjectId.isValid(id)) {
        return res.status(400).json({
          message: "Invalid request ID",
        });
      }

      const result = await db
        .collection("donationRequests")
        .deleteOne({
          _id: new ObjectId(id),
        });

      if (result.deletedCount === 0) {
        return res.status(404).json({
          message: "Donation request not found",
        });
      }

      res.status(200).json({
        message: "Donation request deleted successfully",
      });
    } catch (error) {
      console.error("Admin Delete Request Error:", error);

      res.status(500).json({
        message: "Failed to delete donation request",
      });
    }
  }
);

// ================= VERIFY VOLUNTEER =================

function verifyVolunteer(req, res, next) {
  if (
    req.user.role !== "volunteer" &&
    req.user.role !== "admin"
  ) {
    return res.status(403).json({
      message: "Volunteer access required",
    });
  }

  next();
}

// ================= VOLUNTEER: DASHBOARD STATS =================

app.get(
  "/api/volunteer/stats",
  requireAuth,
  verifyVolunteer,
  async (req, res) => {
    try {
      const totalUsers = await db
        .collection("users")
        .countDocuments({});

      const totalRequests = await db
        .collection("donationRequests")
        .countDocuments({});

      const fundingResult = await db
        .collection("fundings")
        .aggregate([
          {
            $match: {
              status: "success",
            },
          },
          {
            $group: {
              _id: null,
              totalAmount: {
                $sum: "$amount",
              },
              totalTransactions: {
                $sum: 1,
              },
            },
          },
        ])
        .toArray();

      return res.status(200).json({
        success: true,
        totalUsers,
        totalRequests,
        totalFunding: fundingResult[0]?.totalAmount || 0,
        totalTransactions:
          fundingResult[0]?.totalTransactions || 0,
      });
    } catch (error) {
      console.error("Volunteer Stats Error:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to load volunteer dashboard stats.",
      });
    }
  }
);

// ================= VOLUNTEER: GET REQUESTS =================

app.get(
  "/api/volunteer/requests",
  requireAuth,
  verifyVolunteer,
  async (req, res) => {
    try {
      const requests = await db
        .collection("donationRequests")
        .find({})
        .sort({ createdAt: -1 })
        .toArray();

      res.status(200).json(requests);
    } catch (error) {
      console.error("Volunteer Fetch Requests Error:", error);

      res.status(500).json({
        message: "Failed to fetch donation requests",
      });
    }
  }
);

// ================= VOLUNTEER: UPDATE STATUS =================

app.patch(
  "/api/volunteer/requests/:id",
  requireAuth,
  verifyVolunteer,
  async (req, res) => {
    try {
      const { id } = req.params;
      const { status } = req.body;

      const allowedStatuses = [
        "pending",
        "inprogress",
        "completed",
        "cancelled",
      ];

      if (!ObjectId.isValid(id)) {
        return res.status(400).json({
          message: "Invalid request ID",
        });
      }

      if (!allowedStatuses.includes(status)) {
        return res.status(400).json({
          message: "Invalid request status",
        });
      }

      const result = await db
        .collection("donationRequests")
        .updateOne(
          { _id: new ObjectId(id) },
          { $set: { status } }
        );

      if (result.matchedCount === 0) {
        return res.status(404).json({
          message: "Donation request not found",
        });
      }

      res.status(200).json({
        message: "Request status updated successfully",
      });
    } catch (error) {
      console.error("Volunteer Update Request Error:", error);

      res.status(500).json({
        message: "Failed to update request status",
      });
    }
  }
);




 
// ================= FUNDING: INITIALIZE PAYMENT =================


// ================= FUNDING SYSTEM =================

// ================= INITIALIZE FUNDING PAYMENT =================


app.post("/api/funding/init", requireAuth, async (req, res) => {
  let tranId = null;
  let fundingCreated = false;

  try {
    const { amount, phone } = req.body;

    const fundAmount = Number(amount);
    const cleanPhone =
      typeof phone === "string" ? phone.trim() : "";

    // Amount validation
    if (
      !Number.isSafeInteger(fundAmount) ||
      fundAmount < 10 ||
      fundAmount > 50000
    ) {
      return res.status(400).json({
        success: false,
        message: "Funding amount must be between 10 and 50000 BDT.",
      });
    }

    // Phone validation
    if (!/^01[3-9]\d{8}$/.test(cleanPhone)) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid Bangladeshi phone number.",
      });
    }

    // Authenticated user information
    const userId = req.user.id;
    const funderName = req.user.name;
    const funderEmail = req.user.email;

    if (!funderName || !funderEmail) {
      return res.status(400).json({
        success: false,
        message: "Your profile information is incomplete.",
      });
    }

    // Payment configuration
    if (
      !process.env.SSLCOMMERZ_STORE_ID ||
      !process.env.SSLCOMMERZ_STORE_PASSWORD ||
      !process.env.BACKEND_URL ||
      !process.env.FRONTEND_URL
    ) {
      return res.status(500).json({
        success: false,
        message: "Payment configuration is incomplete.",
      });
    }

    const backendUrl =
      process.env.BACKEND_URL.replace(/\/+$/, "");

    const frontendUrl =
      process.env.FRONTEND_URL.replace(/\/+$/, "");

    // Unique transaction ID
    tranId = `BB-${randomUUID()}`;

    const fundingCollection = db.collection("fundings");

    // Create pending funding
    await fundingCollection.insertOne({
      tranId,
      userId,
      userName: funderName,
      userEmail: funderEmail,
      amount: fundAmount,
      currency: "BDT",
      phone: cleanPhone,
      status: "pending",
      createdAt: new Date(),
    });

    fundingCreated = true;

    // Initialize SSLCommerz
    const sslcz = new SSLCommerzPayment(
      process.env.SSLCOMMERZ_STORE_ID,
      process.env.SSLCOMMERZ_STORE_PASSWORD,
      process.env.SSLCOMMERZ_IS_LIVE === "true"
    );

    const paymentData = {
      total_amount: fundAmount,
      currency: "BDT",
      tran_id: tranId,

      success_url: `${backendUrl}/api/funding/success`,
      fail_url: `${backendUrl}/api/funding/fail`,
      cancel_url: `${backendUrl}/api/funding/cancel`,
      ipn_url: `${backendUrl}/api/funding/ipn`,

      shipping_method: "NO",
      product_name: "BloodBridge Funding",
      product_category: "Donation",
      product_profile: "general",

      cus_name: funderName,
      cus_email: funderEmail,
      cus_add1: "Bangladesh",
      cus_city: "Dhaka",
      cus_postcode: "1000",
      cus_country: "Bangladesh",
      cus_phone: cleanPhone,

      num_of_item: 1,
    };

    const response = await sslcz.init(paymentData);

    if (!response?.GatewayPageURL) {
      await fundingCollection.updateOne(
        {
          tranId,
          status: "pending",
        },
        {
          $set: {
            status: "init_failed",
            updatedAt: new Date(),
          },
        }
      );

      return res.status(502).json({
        success: false,
        message: "Unable to initialize payment gateway.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Payment initialized successfully.",
      gatewayUrl: response.GatewayPageURL,
      tranId,
    });
  } catch (error) {
    console.error("Funding Initialization Error:", error);

    if (tranId && fundingCreated) {
      try {
        await db.collection("fundings").updateOne(
          {
            tranId,
            status: "pending",
          },
          {
            $set: {
              status: "init_failed",
              updatedAt: new Date(),
            },
          }
        );
      } catch (dbError) {
        console.error("Funding status update error:", dbError);
      }
    }

    return res.status(500).json({
      success: false,
      message: "Failed to initialize funding payment.",
    });
  }
});


// ================= PAYMENT VERIFICATION =================

async function verifyAndUpdateFunding(paymentData) {
  const { tran_id, val_id } = paymentData || {};

  if (
    typeof tran_id !== "string" ||
    typeof val_id !== "string" ||
    !tran_id.trim() ||
    !val_id.trim()
  ) {
    throw new Error(
      "Transaction ID or Validation ID missing."
    );
  }

  const fundingCollection =
    db.collection("fundings");

  const funding = await fundingCollection.findOne({
    tranId: tran_id,
  });

  if (!funding) {
    throw new Error("Funding transaction not found.");
  }

  // Only pending transactions can be verified
  if (
    !["pending", "success"].includes(funding.status)
  ) {
    throw new Error(
      "Funding transaction is not eligible for verification."
    );
  }

  const sslcz = new SSLCommerzPayment(
    process.env.SSLCOMMERZ_STORE_ID,
    process.env.SSLCOMMERZ_STORE_PASSWORD,
    process.env.SSLCOMMERZ_IS_LIVE === "true"
  );

  // Validate transaction directly with SSLCommerz
  const validation = await sslcz.validate({
    val_id,
  });

  const validStatus = [
    "VALID",
    "VALIDATED",
  ].includes(validation?.status);

  const correctTransaction =
    validation?.tran_id === funding.tranId;

  const correctAmount =
    Number(validation?.amount) ===
    Number(funding.amount);

  const correctCurrency =
    validation?.currency === funding.currency;

  const safeRiskLevel =
    validation?.risk_level == null ||
    String(validation.risk_level) === "0";

  if (
    !validStatus ||
    !correctTransaction ||
    !correctAmount ||
    !correctCurrency ||
    !safeRiskLevel
  ) {
    throw new Error(
      "SSLCommerz payment verification failed."
    );
  }

  // Already successful
  if (funding.status === "success") {
    return true;
  }

  // Atomic update prevents duplicate callback processing
  const result = await fundingCollection.updateOne(
    {
      tranId: funding.tranId,
      status: "pending",
    },
    {
      $set: {
        status: "success",
        valId: val_id,
        paymentDate: new Date(),
        paymentMethod:
          validation.card_type || "SSLCommerz",
        updatedAt: new Date(),
      },
    }
  );

  if (result.modifiedCount === 1) {
    return true;
  }

  // Check if another callback already processed it
  const latest = await fundingCollection.findOne({
    tranId: funding.tranId,
  });

  if (latest?.status === "success") {
    return true;
  }

  throw new Error(
    "Unable to confirm funding payment."
  );
}

// ================= SUCCESS CALLBACK =================

app.post("/api/funding/success", async (req, res) => {
  const frontendUrl =
    process.env.FRONTEND_URL.replace(/\/+$/, "");

  try {
    await verifyAndUpdateFunding(req.body);

    return res.redirect(
      `${frontendUrl}/funding?status=success`
    );
  } catch (error) {
    console.error(
      "Payment Verification Error:",
      error
    );

    return res.redirect(
      `${frontendUrl}/funding?status=failed`
    );
  }
});

// ================= FAIL CALLBACK =================

app.post("/api/funding/fail", async (req, res) => {
  const frontendUrl =
    process.env.FRONTEND_URL.replace(/\/+$/, "");

  // Do not trust unverified fail callback
  // to change the payment status

  return res.redirect(
    `${frontendUrl}/funding?status=failed`
  );
});

// ================= CANCEL CALLBACK =================

app.post("/api/funding/cancel", async (req, res) => {
  const frontendUrl =
    process.env.FRONTEND_URL.replace(/\/+$/, "");

  // Do not mark a payment cancelled
  // based only on an unverified callback

  return res.redirect(
    `${frontendUrl}/funding?status=cancelled`
  );
});

// ================= IPN CALLBACK =================

app.post("/api/funding/ipn", async (req, res) => {
  try {
    await verifyAndUpdateFunding(req.body);

    return res.status(200).send(
      "Funding IPN processed successfully."
    );
  } catch (error) {
    console.error(
      "Funding IPN Error:",
      error
    );

    return res.status(400).send(
      "Funding IPN verification failed."
    );
  }
});

// ================= GET FUNDING HISTORY =================


 // ================= GET FUNDING HISTORY =================
 // Admin & Volunteer Only

app.get("/api/funding", requireAuth, async (req, res) => {
  try {
    // Role protection
    if (!["admin", "volunteer"].includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: "Access denied. Admin or Volunteer only.",
      });
    }

    const fundings = await db
      .collection("fundings")
      .find(
        {
          status: "success",
        },
        {
          projection: {
            _id: 1,
            userName: 1,
            amount: 1,
            currency: 1,
            paymentDate: 1,
            paymentMethod: 1,
          },
        }
      )
      .sort({
        paymentDate: -1,
      })
      .toArray();

    return res.status(200).json({
      success: true,
      fundings: fundings.map((funding) => ({
        _id: funding._id,
        userName:
          funding.userName || "BloodBridge Supporter",
        amount: funding.amount,
        currency: funding.currency || "BDT",
        paymentDate: funding.paymentDate || null,
        paymentMethod:
          funding.paymentMethod || "SSLCommerz",
      })),
    });
  } catch (error) {
    console.error("Funding History Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to load funding history.",
    });
  }
});


// ================= GET TOTAL FUNDING =================

// Admin & Volunteer: Total Successful Funding
app.get("/api/funding/total", requireAuth, async (req, res) => {
  try {
    // Only Admin and Volunteer can access
    if (!["admin", "volunteer"].includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: "Access denied. Admin or Volunteer only.",
      });
    }

    const result = await db
      .collection("fundings")
      .aggregate([
        {
          $match: {
            status: "success",
          },
        },
        {
          $group: {
            _id: null,
            totalAmount: {
              $sum: "$amount",
            },
            totalTransactions: {
              $sum: 1,
            },
          },
        },
      ])
      .toArray();

    return res.status(200).json({
      success: true,
      totalAmount: result[0]?.totalAmount || 0,
      totalTransactions: result[0]?.totalTransactions || 0,
      currency: "BDT",
    });
  } catch (error) {
    console.error("Total Funding Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to calculate total funding.",
    });
  }
});

// ================= END FUNDING SYSTEM =================



// ================= GET DONOR PROFILE =================

app.get("/api/profile", requireAuth, async (req, res) => {
  try {
    if (!ObjectId.isValid(req.user.id)) {
      return res.status(400).json({
        message: "Invalid user ID",
      });
    }

    const user = await db.collection("users").findOne(
      {
        _id: new ObjectId(req.user.id),
      },
      {
        projection: {
          name: 1,
          email: 1,
          bloodGroup: 1,
          district: 1,
          upazila: 1,
          image: 1,
          avatar: 1,
        },
      }
    );

    if (!user) {
      return res.status(404).json({
        message: "User not found",
      });
    }

    res.status(200).json({
      name: user.name || "",
      email: user.email || "",
      bloodGroup: user.bloodGroup || "",
      district: user.district || "",
      upazila: user.upazila || "",
      image: user.image || user.avatar || "",
    });
  } catch (error) {
    console.error("Get Profile Error:", error);

    res.status(500).json({
      message: "Failed to load profile",
    });
  }
});


// ================= UPDATE DONOR PROFILE =================

app.patch("/api/profile", requireAuth, async (req, res) => {
  try {
    const { name, bloodGroup, district, upazila } = req.body;

    if (!name || !bloodGroup || !district || !upazila) {
      return res.status(400).json({
        message: "All fields are required",
      });
    }

    const result = await db.collection("users").updateOne(
      { _id: new ObjectId(req.user.id) },
      {
        $set: {
          name,
          bloodGroup,
          district,
          upazila,
          updatedAt: new Date(),
        },
      }
    );

    if (result.matchedCount === 0) {
      return res.status(404).json({
        message: "User not found",
      });
    }

    res.json({
      message: "Profile updated successfully",
    });
  } catch (error) {
    res.status(500).json({
      message: "Profile update failed",
    });
  }
});

 // ==================== CHATBOT API ====================

async function generateWithRetry(request) {
  const maxRetries = 1;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await ai.models.generateContent(request);
    } catch (error) {
      const status = error.status || error.code;

      console.error("Gemini API Error:", {
        message: error.message,
        status,
        attempt,
      });

      // Retry only for temporary server errors
      if (status === 503 && attempt < maxRetries) {
        console.log("Gemini busy. Retrying in 1 second...");

        await new Promise((resolve) =>
          setTimeout(resolve, 1000)
        );

        continue;
      }

      throw error;
    }
  }

  throw new Error("Gemini request failed after retry.");
}

app.post("/api/chatbot", async (req, res) => {
  try {
    const { message } = req.body;

    // Validate input
    if (
      typeof message !== "string" ||
      !message.trim() ||
      message.length > 1000
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Please enter a valid message (maximum 1000 characters).",
      });
    }

    console.log("Chatbot Question:", message.trim());

    const response = await generateWithRetry({
     model: "gemini-3.5-flash-lite",
      contents: message.trim(),
      config: {
        temperature: 0.4,
        maxOutputTokens: 256,
        systemInstruction: `
You are BloodBridge AI, a helpful blood donation assistant.

Rules:
- Answer blood donation and BloodBridge platform questions.
- Keep answers short, clear, and friendly.
- Use simple language.
- Never diagnose medical conditions.
- Never prescribe medicine.
- Never make personal medical eligibility decisions.
- For personal medical questions, recommend consulting a qualified healthcare professional.
- For emergencies, advise contacting local emergency services.
- Do not invent blood donor availability or platform data.
- Provide accurate general blood donation information.
`,
      },
    });

    const reply = response.text?.trim();

    if (!reply) {
      return res.status(503).json({
        success: false,
        message:
          "AI service returned an empty response. Please try again.",
      });
    }

    console.log("Chatbot Response Received");

    return res.status(200).json({
      success: true,
      reply,
      disclaimer:
        "This chatbot provides general information only, not professional medical advice. Consult a healthcare professional for medical decisions.",
    });
  } catch (error) {
    console.error("Chatbot Error:", {
      message: error.message,
      status: error.status,
      code: error.code,
    });

    const status = error.status || error.code;

    if (status === 503) {
      return res.status(503).json({
        success: false,
        message:
          "AI service is temporarily busy. Please try again.",
      });
    }

    if (status === 429) {
      return res.status(429).json({
        success: false,
        message:
          "AI request limit reached. Please try again later.",
      });
    }

    if (status === 400) {
      return res.status(400).json({
        success: false,
        message:
          "Invalid AI request. Please try another question.",
      });
    }

    return res.status(500).json({
      success: false,
      message:
        "Chatbot is temporarily unavailable. Please try again later.",
    });
  }
});

// ==================== END CHATBOT API ====================



// ==================== SERVER START ====================




} catch (error) {
  console.error("MongoDB Connection Failed:", error);
  throw error;
}
}

const serverReady = startServer();
export { serverReady };
export default app;

// Local development server
if (!process.env.VERCEL) {
  serverReady
    .then(() => {
      app.listen(process.env.PORT || 5000, () => {
        console.log(`Server running on port ${process.env.PORT || 5000}`);
      });
    })
    .catch((error) => {
      console.error("Server startup failed:", error);
    });
}